import { approvePending, listPendingApprovals } from "./runtime/human-approval.js";

export function dispatchCli(args: ReadonlyArray<string>): number | null {
  const command = args[0];
  if (command === undefined) {
    return null;
  }
  if (command === "approve") {
    const id = args[1];
    if (!id) {
      process.stderr.write("usage: infomaniak-admin-mcp approve <approval-id>\n");
      return 1;
    }
    const result = approvePending(id);
    if (!result.ok) {
      process.stderr.write(`${result.reason}\n`);
      return 1;
    }
    process.stdout.write(`Approved ${id}. The pending apply can now proceed.\n`);
    return 0;
  }
  if (command === "pending") {
    const pending = listPendingApprovals();
    if (pending.length === 0) {
      process.stdout.write("No pending approvals.\n");
      return 0;
    }
    for (const item of pending) {
      process.stdout.write(
        `${item.id}  ${item.summary}  expires ${new Date(item.expiresAt).toISOString()}\n`,
      );
    }
    return 0;
  }
  return null;
}
