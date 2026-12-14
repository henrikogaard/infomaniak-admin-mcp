import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  countPasswordSources,
  generatePassword,
  resolvePassword,
} from "../../src/runtime/secret-input.js";

describe("secret input", () => {
  const previous = { ...process.env };
  let directory: string | undefined;

  afterEach(() => {
    process.env = { ...previous };
    if (directory) {
      rmSync(directory, { recursive: true, force: true });
      directory = undefined;
    }
  });

  it("requires exactly one password source", () => {
    expect(countPasswordSources({})).toBe(0);
    expect(countPasswordSources({ password: "Abcdefg1!" })).toBe(1);
    expect(
      countPasswordSources({ password: "Abcdefg1!", generate_password: true }),
    ).toBe(2);
  });

  it("generates a mailbox-policy password", () => {
    const password = generatePassword("mailbox");
    expect(password.length).toBeGreaterThanOrEqual(8);
    expect(password).toMatch(/[a-z]/u);
    expect(password).toMatch(/[A-Z]/u);
    expect(password).toMatch(/\d/u);
    expect(password).toMatch(/[^A-Za-z0-9]/u);
  });

  it("reads a password from env or an absolute file", () => {
    process.env["MCP_TEST_MAILBOX_PASSWORD"] = "EnvPass1!";
    expect(
      resolvePassword({ password_env: "MCP_TEST_MAILBOX_PASSWORD" }, "mailbox"),
    ).toEqual({ password: "EnvPass1!", generated: false });

    directory = mkdtempSync(join(tmpdir(), "infomaniak-secret-"));
    const filePath = join(directory, "password.txt");
    writeFileSync(filePath, "FilePass1!\n");
    expect(resolvePassword({ password_file: filePath }, "mailbox")).toEqual({
      password: "FilePass1!",
      generated: false,
    });
  });

  it("rejects a relative password_file path", () => {
    expect(() =>
      resolvePassword({ password_file: "relative.txt" }, "mailbox"),
    ).toThrow(/absolute path/u);
  });
});
