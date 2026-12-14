import { randomInt } from "node:crypto";
import { isAbsolute } from "node:path";
import { readFileSync } from "node:fs";

import { z } from "zod";

export type PasswordPolicy = "mailbox" | "hosting_user";

const LOWER = "abcdefghijkmnopqrstuvwxyz";
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const DIGITS = "23456789";
const SPECIAL = "!@#$%^&*-_=+";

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
      "Name of a local environment variable that holds the password. The value is read on the server at apply time.",
    ),
  password_file: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Absolute path to a local file whose entire contents (trimmed) are the password. Read on the server at apply time.",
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
    if (!isAbsolute(input.password_file)) {
      throw new Error("password_file must be an absolute path.");
    }
    const value = readFileSync(input.password_file, "utf8").trim();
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
