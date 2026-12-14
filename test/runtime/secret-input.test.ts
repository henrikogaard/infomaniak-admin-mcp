import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { _resetConfigCache } from "../../src/config.js";

import {
  countPasswordSources,
  generatePassword,
  resolvePassword,
} from "../../src/runtime/secret-input.js";

describe("secret input", () => {
  const previous = { ...process.env };
  let directory: string | undefined;

  beforeEach(() => {
    _resetConfigCache();
  });

  afterEach(() => {
    process.env = { ...previous };
    _resetConfigCache();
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

  it("rejects password variables unless the operator allowed the exact name", () => {
    process.env["MCP_TEST_MAILBOX_PASSWORD"] = "EnvPass1!";
    process.env["INFOMANIAK_PASSWORD_ENV_ALLOW"] = "MCP_TEST_MAILBOX_PASSWORD_OTHER";
    expect(() =>
      resolvePassword({ password_env: "MCP_TEST_MAILBOX_PASSWORD" }, "mailbox"),
    ).toThrow(/INFOMANIAK_PASSWORD_ENV_ALLOW/u);
  });

  it("reads a password from an allowed variable", () => {
    process.env["INFOMANIAK_PASSWORD_ENV_ALLOW"] = "OTHER, MCP_TEST_MAILBOX_PASSWORD";
    process.env["MCP_TEST_MAILBOX_PASSWORD"] = "EnvPass1!";
    expect(
      resolvePassword({ password_env: "MCP_TEST_MAILBOX_PASSWORD" }, "mailbox"),
    ).toEqual({ password: "EnvPass1!", generated: false });
  });

  it("reads a password from an absolute file", () => {
    directory = mkdtempSync(join(tmpdir(), "infomaniak-secret-"));
    process.env["INFOMANIAK_PASSWORD_FILE_DIR"] = directory;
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

  it("rejects password files outside the configured directory", () => {
    directory = mkdtempSync(join(tmpdir(), "infomaniak-secret-"));
    const allowedDirectory = join(directory, "allowed");
    const outsideFile = join(directory, "outside.txt");
    writeFileSync(outsideFile, "OutsidePass1!\n");
    process.env["INFOMANIAK_PASSWORD_FILE_DIR"] = allowedDirectory;

    expect(() =>
      resolvePassword({ password_file: outsideFile }, "mailbox"),
    ).toThrow(/configured password file directory/u);
  });

  it("rejects symlinks and oversized password files", () => {
    directory = mkdtempSync(join(tmpdir(), "infomaniak-secret-"));
    process.env["INFOMANIAK_PASSWORD_FILE_DIR"] = directory;
    const targetPath = join(directory, "target.txt");
    const linkPath = join(directory, "password-link.txt");
    const largePath = join(directory, "large.txt");
    writeFileSync(targetPath, "TargetPass1!\n");
    symlinkSync(targetPath, linkPath);
    writeFileSync(largePath, "A".repeat(5000));

    expect(() =>
      resolvePassword({ password_file: linkPath }, "mailbox"),
    ).toThrow(/regular file and not a symlink/u);
    expect(() =>
      resolvePassword({ password_file: largePath }, "mailbox"),
    ).toThrow(/at most 4096 bytes/u);
  });
});
