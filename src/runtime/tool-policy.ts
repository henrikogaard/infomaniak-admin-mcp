import { loadConfig } from "../config.js";
import { getToolCapability } from "../tools/capabilities.js";
import type { ToolDefinition } from "../tools/types.js";

export class ToolPolicyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolPolicyError";
  }
}

export function isReadOnlyMode(): boolean {
  const config = loadConfig();
  if (config.INFOMANIAK_ALLOW_WRITES) {
    return false;
  }
  return config.INFOMANIAK_READ_ONLY;
}

export function writesEnabled(): boolean {
  return !isReadOnlyMode();
}

export function isMutatingTool(tool: ToolDefinition): boolean {
  if (tool.annotations?.readOnlyHint === true) {
    return false;
  }
  if (tool.annotations?.readOnlyHint === false) {
    return true;
  }
  if (tool.annotations?.destructiveHint === true) {
    return true;
  }
  return getToolCapability(tool).risk !== "read";
}

export function evaluateToolPolicy(
  tool: ToolDefinition,
): { allowed: true } | { allowed: false; reason: string } {
  const config = loadConfig();
  const deny = config.INFOMANIAK_TOOL_DENY;
  if (deny.includes(tool.name)) {
    return {
      allowed: false,
      reason: `Tool '${tool.name}' is blocked by INFOMANIAK_TOOL_DENY.`,
    };
  }
  const allow = config.INFOMANIAK_TOOL_ALLOW;
  if (allow.length > 0 && !allow.includes(tool.name)) {
    return {
      allowed: false,
      reason: `Tool '${tool.name}' is not included in INFOMANIAK_TOOL_ALLOW.`,
    };
  }
  if (isReadOnlyMode() && isMutatingTool(tool)) {
    return {
      allowed: false,
      reason:
        `Tool '${tool.name}' is blocked because the server is in read-only mode. ` +
        "Set INFOMANIAK_ALLOW_WRITES=true (or INFOMANIAK_READ_ONLY=false) to opt in to writes.",
    };
  }
  return { allowed: true };
}

export function assertToolAllowed(tool: ToolDefinition): void {
  const decision = evaluateToolPolicy(tool);
  if (!decision.allowed) {
    throw new ToolPolicyError(decision.reason);
  }
}

export function assertWritesAllowed(toolName: string): void {
  if (isReadOnlyMode()) {
    throw new ToolPolicyError(
      `Write methods are disabled for '${toolName}' while the server is in read-only mode. ` +
        "Set INFOMANIAK_ALLOW_WRITES=true (or INFOMANIAK_READ_ONLY=false) to opt in to writes.",
    );
  }
}

export function filterToolsForClient(
  tools: ReadonlyArray<ToolDefinition>,
): ToolDefinition[] {
  return tools.filter((tool) => evaluateToolPolicy(tool).allowed);
}
