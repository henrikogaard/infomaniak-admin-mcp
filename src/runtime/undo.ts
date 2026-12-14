import type { ToolDefinition } from "../tools/types.js";

import { auditToolExecution } from "./audit-log.js";
import { withInternalApply } from "./internal-apply.js";
import { assertToolAllowed } from "./tool-policy.js";

export async function runReversingTool(
  tool: ToolDefinition,
  params: Record<string, unknown>,
): Promise<unknown> {
  assertToolAllowed(tool);
  const first = await auditToolExecution(tool, params, () => tool.handler(params));
  if (!isPlanResult(first)) {
    return first;
  }
  const token = first.confirmation_token;
  if (typeof token !== "string" || token.length === 0) {
    throw new Error(
      `Reversing tool ${tool.name} returned a plan without a confirmation handle; undo cannot complete.`,
    );
  }
  const applyParams = { ...params, confirmation_token: token };
  const applied = await withInternalApply(token, () =>
    auditToolExecution(tool, applyParams, () => tool.handler(applyParams)),
  );
  if (isPlanResult(applied)) {
    throw new Error(
      `Reversing tool ${tool.name} did not apply after confirmation. History was not marked undone.`,
    );
  }
  return applied;
}

function isPlanResult(
  value: unknown,
): value is { status: "plan"; confirmation_token?: unknown } {
  return (
    typeof value === "object" &&
    value !== null &&
    "status" in value &&
    (value as { status?: unknown }).status === "plan"
  );
}
