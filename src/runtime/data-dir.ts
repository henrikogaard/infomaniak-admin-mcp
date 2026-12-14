import { homedir } from "node:os";
import { join } from "node:path";

export function defaultDataDir(): string {
  return join(homedir(), ".infomaniak-admin-mcp");
}

export function defaultAuditLogPath(): string {
  return join(defaultDataDir(), "audit.jsonl");
}

export function defaultApprovalDir(): string {
  return join(defaultDataDir(), "approvals");
}

export function defaultPasswordFileDir(): string {
  return join(defaultDataDir(), "secrets");
}

export function resolveApprovalDir(): string {
  const override = process.env["INFOMANIAK_APPROVAL_DIR"];
  if (override && override.trim().length > 0) {
    return override.trim();
  }
  return defaultApprovalDir();
}
