import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dispatchCli } from "../../src/cli.js";
import { _resetConfigCache } from "../../src/config.js";
import {
  _resetConfirmationTokens,
  consumeConfirmationToken,
  grantApprovalForTests,
  mintConfirmationToken,
} from "../../src/runtime/confirmation-store.js";
import { withInternalApply } from "../../src/runtime/internal-apply.js";
import { listPendingApprovals } from "../../src/runtime/human-approval.js";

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
    vi.restoreAllMocks();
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

  it("shows a pending operation and target without recording the full request", () => {
    const fingerprint = JSON.stringify({
      tool: "infomaniak_create_mailbox",
      input: { mail_hosting_id: 13, mailbox_name: "team", password: "sensitive" },
      current: { private: "sensitive" },
      password_source: "inline-sha256:sensitive",
    });
    const { token } = mintConfirmationToken(fingerprint);
    const output = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    expect(dispatchCli(["pending"])).toBe(0);
    const line = String(output.mock.calls[0]?.[0]);
    expect(line).toContain("infomaniak_create_mailbox");
    expect(line).toContain("team");
    expect(line).toContain("13");
    expect(line).not.toContain("sensitive");
    const file = readFileSync(join(directory, `${token}.pending.json`), "utf8");
    expect(file).not.toContain("sensitive");
    expect(dispatchCli(["approve", token])).toBe(0);
    expect(listPendingApprovals()).toEqual([]);
    expect(consumeConfirmationToken(token, fingerprint)).toBe(true);
  });

  it("still requires the fingerprint to match after approval", () => {
    const { token } = mintConfirmationToken("op:write");
    grantApprovalForTests(token);
    expect(consumeConfirmationToken(token, "op:other")).toBe(false);
    expect(consumeConfirmationToken(token, "op:write")).toBe(true);
  });

  it("allows an in-process reversing apply to skip the extra operator step", async () => {
    const { token } = mintConfirmationToken("op:undo-inner");
    const consumed = await withInternalApply(token, async () =>
      consumeConfirmationToken(token, "op:undo-inner"),
    );
    expect(consumed).toBe(true);
    expect(listPendingApprovals()).toEqual([]);
  });

  it("does not exempt an unrelated concurrent apply", async () => {
    const { token } = mintConfirmationToken("op:parallel-write");
    let releaseInternalApply: (() => void) | undefined;
    let markInternalApplyEntered: (() => void) | undefined;
    const internalApplyEntered = new Promise<void>((resolve) => {
      markInternalApplyEntered = resolve;
    });
    const internalApplyRelease = new Promise<void>((resolve) => {
      releaseInternalApply = resolve;
    });

    const internalApply = withInternalApply("other-token", async () => {
      markInternalApplyEntered?.();
      await internalApplyRelease;
      expect(() => consumeConfirmationToken(token, "op:parallel-write"))
        .toThrow(/Operator approval is required/u);
    });
    await internalApplyEntered;

    try {
      expect(() =>
        consumeConfirmationToken(token, "op:parallel-write"),
      ).toThrow(/Operator approval is required/u);
    } finally {
      releaseInternalApply?.();
      await internalApply;
    }
  });
});
