import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod/v3";

import { _resetConfigCache } from "../../src/config.js";
import {
  _resetConfirmationTokens,
  consumeConfirmationToken,
  mintConfirmationToken,
} from "../../src/runtime/confirmation-store.js";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runReversingTool } from "../../src/runtime/undo.js";
import { defineTool } from "../../src/tools/types.js";

const ORIGINAL_ENV = { ...process.env };

describe("runReversingTool", () => {
  let directory: string;
  let calls: Array<{ confirmation_token?: string }>;

  const reverseTool = defineTool({
    name: "infomaniak_delete_site",
    description: "Delete a site. Two-phase confirmation.",
    inputSchema: z.object({
      fqdn: z.string(),
      confirmation_token: z.string().uuid().optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: true },
    capability: { scope: "admin", risk: "destructive", confirmationRequired: true },
    handler: async (input) => {
      calls.push({ confirmation_token: input.confirmation_token });
      const fingerprint = JSON.stringify({
        tool: "infomaniak_delete_site",
        fqdn: input.fqdn,
      });
      if (!input.confirmation_token) {
        const { token, expiresAt } = mintConfirmationToken(fingerprint);
        return {
          status: "plan" as const,
          confirmation_token: token,
          token_expires_at: expiresAt.toISOString(),
        };
      }
      if (!consumeConfirmationToken(input.confirmation_token, fingerprint)) {
        throw new Error("invalid token");
      }
      return { status: "applied" as const, fqdn: input.fqdn };
    },
  });

  beforeEach(() => {
    directory = mkdtempSync(join(tmpdir(), "infomaniak-undo-audit-"));
    calls = [];
    process.env = { ...ORIGINAL_ENV };
    process.env["INFOMANIAK_API_TOKEN"] = "x".repeat(40);
    process.env["INFOMANIAK_ALLOW_WRITES"] = "true";
    process.env["INFOMANIAK_AUDIT_LOG_ENABLED"] = "true";
    process.env["INFOMANIAK_AUDIT_LOG_PATH"] = join(directory, "audit.jsonl");
    _resetConfigCache();
    _resetConfirmationTokens();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    _resetConfigCache();
    _resetConfirmationTokens();
    rmSync(directory, { recursive: true, force: true });
  });

  it("completes a two-phase reversing tool and records audit entries", async () => {
    process.env["INFOMANIAK_HUMAN_APPROVAL"] = "true";
    process.env["INFOMANIAK_APPROVAL_DIR"] = directory;
    _resetConfigCache();
    const result = (await runReversingTool(reverseTool, {
      fqdn: "example.com",
    })) as { status: string; fqdn?: string };
    expect(result).toEqual({ status: "applied", fqdn: "example.com" });
    expect(calls).toHaveLength(2);
    expect(calls[0]?.confirmation_token).toBeUndefined();
    expect(calls[1]?.confirmation_token).toMatch(
      /^[0-9a-f-]{36}$/u,
    );

    const { readAuditLog } = await import("../../src/runtime/audit-log.js");
    const entries = await readAuditLog({ limit: 20 });
    expect(entries.map((entry) => entry.phase)).toEqual(
      expect.arrayContaining(["plan", "apply_attempt", "applied"]),
    );
  });

  it("does not treat a leftover plan as success", async () => {
    const stuck = defineTool({
      name: "infomaniak_delete_site",
      description: "Always plans.",
      inputSchema: z.object({ fqdn: z.string(), confirmation_token: z.string().optional() }),
      annotations: { readOnlyHint: false, destructiveHint: true },
      capability: { scope: "admin", risk: "destructive", confirmationRequired: true },
      handler: async () => ({
        status: "plan" as const,
        confirmation_token: mintConfirmationToken("stuck").token,
      }),
    });
    await expect(runReversingTool(stuck, { fqdn: "example.com" })).rejects.toThrow(
      /did not apply after confirmation/u,
    );
  });
});
