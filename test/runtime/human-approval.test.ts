import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { _resetConfigCache } from "../../src/config.js";
import {
  _resetConfirmationTokens,
  consumeConfirmationToken,
  grantApprovalForTests,
  mintConfirmationToken,
} from "../../src/runtime/confirmation-store.js";
import { withInternalApply } from "../../src/runtime/internal-apply.js";

const ORIGINAL_ENV = { ...process.env };

describe("out-of-band apply approval", () => {
  let directory: string;

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "infomaniak-approvals-"));
    process.env = { ...ORIGINAL_ENV };
    process.env["INFOMANIAK_API_TOKEN"] = "x".repeat(40);
    process.env["INFOMANIAK_HUMAN_APPROVAL"] = "true";
    process.env["INFOMANIAK_APPROVAL_DIR"] = directory;
    _resetConfigCache();
    _resetConfirmationTokens();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    _resetConfigCache();
    _resetConfirmationTokens();
    rmSync(directory, { recursive: true, force: true });
  });

  it("does not consume a handle until the operator approves it", () => {
    const { token, humanApprovalRequired } = mintConfirmationToken("op:write");
    expect(humanApprovalRequired).toBe(true);
    expect(() => consumeConfirmationToken(token, "op:write")).toThrow(
      /Operator approval is required/u,
    );
    grantApprovalForTests(token);
    expect(consumeConfirmationToken(token, "op:write")).toBe(true);
    expect(consumeConfirmationToken(token, "op:write")).toBe(false);
  });

  it("still requires the fingerprint to match after approval", () => {
    const { token } = mintConfirmationToken("op:write");
    grantApprovalForTests(token);
    expect(consumeConfirmationToken(token, "op:other")).toBe(false);
    expect(consumeConfirmationToken(token, "op:write")).toBe(true);
  });

  it("allows an in-process reversing apply to skip the extra operator step", async () => {
    const { token } = mintConfirmationToken("op:undo-inner");
    const consumed = await withInternalApply(async () =>
      consumeConfirmationToken(token, "op:undo-inner"),
    );
    expect(consumed).toBe(true);
  });
});
