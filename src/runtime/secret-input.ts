import { createHash, randomInt } from "node:crypto";
import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";

import { z } from "zod/v3";

import { loadConfig } from "../config.js";

export type PasswordPolicy = "mailbox" | "hosting_user";

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SPECIAL = "!@#$%^&*-_=+";
const MAX_PASSWORD_FILE_BYTES = 4096;

export const PasswordSourceFields = {
  password: z
    .string()
    .min(8)
    .optional()
    .describe(
      "Password value. Prefer generate_password, password_env, or password_file so the secret is not passed as a tool argument.",
    ),
  password_env: z
    .string()
    .min(1)
    .regex(/^[A-Za-z_][A-Za-z0-9_]*$/u, "password_env must be an environment variable name")
    .optional()
    .describe(
      "Name listed in INFOMANIAK_PASSWORD_ENV_ALLOW. The server reads its value at apply time.",
    ),
  password_file: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Absolute path to a regular file inside INFOMANIAK_PASSWORD_FILE_DIR whose trimmed contents are the password. Read on the server at apply time; maximum 4096 bytes.",
    ),
  generate_password: z
    .boolean()
    .optional()
    .describe(
      "If true, the server generates a password that meets the product policy and returns it once in the apply result.",
    ),
};

export function countPasswordSources(input: {
  password?: string | undefined;
  password_env?: string | undefined;
  password_file?: string | undefined;
  generate_password?: boolean | undefined;
}): number {
  return [
    input.password !== undefined,
    input.password_env !== undefined,
    input.password_file !== undefined,
    input.generate_password === true,
  ].filter(Boolean).length;
}

export function passwordSourceFingerprint(input: {
  password?: string | undefined;
  password_env?: string | undefined;
  password_file?: string | undefined;
  generate_password?: boolean | undefined;
}): string {
  if (input.generate_password === true) {
    return "generated";
  }
  if (input.password_env !== undefined) {
    return `env:${input.password_env}`;
  }
  if (input.password_file !== undefined) {
    return `file:${input.password_file}`;
  }
  if (input.password !== undefined) {
    const digest = createHash("sha256").update(input.password).digest("hex");
    return `inline-sha256:${digest}`;
  }
  throw new Error("No password source was provided.");
}

export function refinePasswordSources(
  input: {
    password?: string | undefined;
    password_env?: string | undefined;
    password_file?: string | undefined;
    generate_password?: boolean | undefined;
  },
  ctx: z.RefinementCtx,
): void {
  if (countPasswordSources(input) !== 1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message:
        "Provide exactly one of password, password_env, password_file, or generate_password: true.",
    });
  }
}

export function resolvePassword(
  input: {
    password?: string | undefined;
    password_env?: string | undefined;
    password_file?: string | undefined;
    generate_password?: boolean | undefined;
  },
  policy: PasswordPolicy,
): { password: string; generated: boolean } {
  if (input.generate_password === true) {
    return { password: generatePassword(policy), generated: true };
  }
  if (input.password_env !== undefined) {
    if (!loadConfig().INFOMANIAK_PASSWORD_ENV_ALLOW.includes(input.password_env)) {
      throw new Error("password_env must be listed in INFOMANIAK_PASSWORD_ENV_ALLOW.");
    }
    const value = process.env[input.password_env];
    if (!value) {
      throw new Error(
        `Environment variable ${input.password_env} is not set or is empty.`,
      );
    }
    assertPasswordPolicy(value, policy);
    return { password: value, generated: false };
  }
  if (input.password_file !== undefined) {
    const value = readPasswordFile(input.password_file).trim();
    if (value.length === 0) {
      throw new Error("password_file is empty.");
    }
    assertPasswordPolicy(value, policy);
    return { password: value, generated: false };
  }
  if (input.password !== undefined) {
    assertPasswordPolicy(input.password, policy);
    return { password: input.password, generated: false };
  }
  throw new Error("No password source was provided.");
}

function readPasswordFile(filePath: string): string {
  if (!isAbsolute(filePath)) {
    throw new Error("password_file must be an absolute path.");
  }

  const configuredDirectory = loadConfig().INFOMANIAK_PASSWORD_FILE_DIR;
  const resolvedFilePath = resolve(filePath);
  if (!isPathInside(resolvedFilePath, configuredDirectory)) {
    throw new Error(
      "password_file must be inside the configured password file directory.",
    );
  }

  const pathStat = lstatSync(resolvedFilePath);
  if (pathStat.isSymbolicLink() || !pathStat.isFile()) {
    throw new Error("password_file must be a regular file and not a symlink.");
  }
  const realDirectory = realpathSync(configuredDirectory);
  const realFilePath = realpathSync(resolvedFilePath);
  if (!isPathInside(realFilePath, realDirectory)) {
    throw new Error(
      "password_file must be inside the configured password file directory.",
    );
  }

  const noFollow = constants.O_NOFOLLOW ?? 0;
  const nonBlocking = constants.O_NONBLOCK ?? 0;
  const descriptor = openSync(
    realFilePath,
    constants.O_RDONLY | noFollow | nonBlocking,
  );
  try {
    const descriptorStat = fstatSync(descriptor);
    if (
      !descriptorStat.isFile() ||
      descriptorStat.dev !== pathStat.dev ||
      descriptorStat.ino !== pathStat.ino
    ) {
      throw new Error("password_file must remain the same regular file.");
    }
    if (descriptorStat.size > MAX_PASSWORD_FILE_BYTES) {
      throw new Error(
        `password_file must be at most ${MAX_PASSWORD_FILE_BYTES} bytes.`,
      );
    }

    const buffer = Buffer.alloc(MAX_PASSWORD_FILE_BYTES + 1);
    let bytesRead = 0;
    while (bytesRead < buffer.length) {
      const count = readSync(
        descriptor,
        buffer,
        bytesRead,
        buffer.length - bytesRead,
        bytesRead,
      );
      if (count === 0) {
        break;
      }
      bytesRead += count;
    }
    if (bytesRead > MAX_PASSWORD_FILE_BYTES) {
      throw new Error(
        `password_file must be at most ${MAX_PASSWORD_FILE_BYTES} bytes.`,
      );
    }
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    closeSync(descriptor);
  }
}

function isPathInside(candidate: string, directory: string): boolean {
  const pathFromDirectory = relative(directory, candidate);
  return (
    pathFromDirectory.length > 0 &&
    pathFromDirectory !== ".." &&
    !pathFromDirectory.startsWith(`..${sep}`) &&
    !isAbsolute(pathFromDirectory)
  );
}

export function generatePassword(policy: PasswordPolicy): string {
  const alphabet = LOWER + UPPER + DIGITS + SPECIAL;
  const chars = [
    pick(LOWER),
    pick(UPPER),
    pick(DIGITS),
    pick(SPECIAL),
  ];
  const length = 20;
  while (chars.length < length) {
    chars.push(pick(alphabet));
  }
  for (let i = chars.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    const current = chars[i];
    const swap = chars[j];
    if (current === undefined || swap === undefined) {
      continue;
    }
    chars[i] = swap;
    chars[j] = current;
  }
  const password = chars.join("");
  assertPasswordPolicy(password, policy);
  return password;
}

export function assertPasswordPolicy(
  password: string,
  policy: PasswordPolicy,
): void {
  if (password.length < 8) {
    throw new Error("password must be at least 8 characters");
  }
  if (!/[a-z]/u.test(password)) {
    throw new Error("password must contain at least one lowercase letter");
  }
  if (!/[A-Z]/u.test(password)) {
    throw new Error("password must contain at least one uppercase letter");
  }
  if (!/\d/u.test(password)) {
    throw new Error("password must contain at least one digit");
  }
  if (policy === "mailbox" && !/[^A-Za-z0-9]/u.test(password)) {
    throw new Error("password must contain at least one special character");
  }
}

function pick(alphabet: string): string {
  return alphabet[randomInt(alphabet.length)] ?? "A";
}
