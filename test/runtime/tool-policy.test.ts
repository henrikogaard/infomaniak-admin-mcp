import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod/v3";

import { _resetConfigCache } from "../../src/config.js";
import { runTool } from "../../src/tool-handler.js";
import {
  evaluateToolPolicy,
  filterToolsForClient,
  isMutatingTool,
  isReadOnlyMode,
} from "../../src/runtime/tool-policy.js";
import { defineTool } from "../../src/tools/types.js";

const ORIGINAL_ENV = { ...process.env };

const readTool = defineTool({
  name: "infomaniak_overview",
  description: "Read-only overview",
  inputSchema: z.object({}),
  annotations: { readOnlyHint: true },
  handler: async () => ({ ok: true }),
});

const writeTool = defineTool({
  name: "infomaniak_create_mailbox",
  description: "Create a mailbox. Two-phase confirmation.",
  inputSchema: z.object({ confirmation_token: z.string().optional() }),
  annotations: { readOnlyHint: false, destructiveHint: true },
  handler: async () => ({ status: "plan" }),
});

function resetEnv(): void {
  process.env = { ...ORIGINAL_ENV };
  process.env["INFOMANIAK_API_TOKEN"] = "x".repeat(40);
  delete process.env["INFOMANIAK_READ_ONLY"];
  delete process.env["INFOMANIAK_ALLOW_WRITES"];
  delete process.env["INFOMANIAK_TOOL_ALLOW"];
  delete process.env["INFOMANIAK_TOOL_DENY"];
  _resetConfigCache();
}

describe("tool policy", () => {
  beforeEach(() => {
    resetEnv();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    _resetConfigCache();
  });

  it("defaults to read-only mode", () => {
    expect(isReadOnlyMode()).toBe(true);
    expect(isMutatingTool(readTool)).toBe(false);
    expect(isMutatingTool(writeTool)).toBe(true);
    expect(evaluateToolPolicy(readTool)).toEqual({ allowed: true });
    expect(evaluateToolPolicy(writeTool).allowed).toBe(false);
  });

  it("requires an explicit read-only hint before admitting a tool by default", () => {
    const unclassified = { ...readTool, annotations: {} };
    expect(evaluateToolPolicy(unclassified).allowed).toBe(false);
    expect(filterToolsForClient([unclassified])).toEqual([]);
  });

  it("enables writes only after an explicit opt-in", () => {
    process.env["INFOMANIAK_ALLOW_WRITES"] = "true";
    _resetConfigCache();
    expect(isReadOnlyMode()).toBe(false);
    expect(evaluateToolPolicy(writeTool)).toEqual({ allowed: true });
  });

  it("also enables writes when INFOMANIAK_READ_ONLY=false", () => {
    process.env["INFOMANIAK_READ_ONLY"] = "false";
    _resetConfigCache();
    expect(isReadOnlyMode()).toBe(false);
    expect(evaluateToolPolicy(writeTool)).toEqual({ allowed: true });
  });

  it("deny list wins over allow list and write opt-in", () => {
    process.env["INFOMANIAK_ALLOW_WRITES"] = "true";
    process.env["INFOMANIAK_TOOL_ALLOW"] = "infomaniak_overview,infomaniak_create_mailbox";
    process.env["INFOMANIAK_TOOL_DENY"] = "infomaniak_create_mailbox";
    _resetConfigCache();
    expect(evaluateToolPolicy(readTool)).toEqual({ allowed: true });
    expect(evaluateToolPolicy(writeTool).reason).toMatch(/INFOMANIAK_TOOL_DENY/u);
  });

  it("allow list blocks tools that are not named even when they are read-only", () => {
    process.env["INFOMANIAK_TOOL_ALLOW"] = "infomaniak_create_mailbox";
    _resetConfigCache();
    expect(evaluateToolPolicy(readTool).allowed).toBe(false);
    expect(evaluateToolPolicy(writeTool).allowed).toBe(false);
  });

  it("hides mutating tools from the client list in read-only mode", () => {
    expect(filterToolsForClient([readTool, writeTool]).map((tool) => tool.name)).toEqual([
      "infomaniak_overview",
    ]);
  });

  it("enforces the policy at call time even if the tool is in the registry", async () => {
    const result = await runTool([readTool, writeTool], "infomaniak_create_mailbox", {});
    expect(result.isError).toBe(true);
    expect(result.content[0]).toMatchObject({
      type: "text",
      text: expect.stringMatching(/read-only mode/u),
    });
  });

  it("runs allowed read tools in read-only mode", async () => {
    const result = await runTool([readTool, writeTool], "infomaniak_overview", {});
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ ok: true });
  });
});
