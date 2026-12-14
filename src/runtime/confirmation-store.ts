import { randomUUID } from "node:crypto";

import { loadConfig } from "../config.js";

import { approvePending, clearApproval, isApprovalGranted, writePendingApproval } from "./human-approval.js";
import { isInternalApply } from "./internal-apply.js";

interface TokenRecord {
  token: string;
  fingerprint: string;
  expiresAt: number;
}

const records = new Map<string, TokenRecord>();

export function mintConfirmationToken(fingerprint: string): {
  token: string;
  expiresAt: Date;
  humanApprovalRequired: boolean;
} {
  purgeExpiredTokens();
  const ttlMs = loadConfig().CONFIRMATION_TTL_SECONDS * 1000;
  const token = randomUUID();
  const expiresAt = Date.now() + ttlMs;
  const humanApprovalRequired = loadConfig().INFOMANIAK_HUMAN_APPROVAL;
  if (humanApprovalRequired) {
    writePendingApproval({
      id: token,
      fingerprint,
      expiresAt,
      createdAt: Date.now(),
    });
  }
  records.set(token, { token, fingerprint, expiresAt });
  return { token, expiresAt: new Date(expiresAt), humanApprovalRequired };
}

export function consumeConfirmationToken(
  token: string,
  fingerprint: string,
): boolean {
  purgeExpiredTokens();
  const record = records.get(token);
  if (!record) {
    return false;
  }
  if (record.fingerprint !== fingerprint) {
    return false;
  }
  if (
    loadConfig().INFOMANIAK_HUMAN_APPROVAL &&
    !isInternalApply(token) &&
    !isApprovalGranted(token)
  ) {
    throw new Error(
      `Operator approval is required before this change can be applied. ` +
        `On the host running this server, run: infomaniak-admin-mcp approve ${token}`,
    );
  }
  records.delete(token);
  if (loadConfig().INFOMANIAK_HUMAN_APPROVAL) {
    clearApproval(token);
  }
  return true;
}

export function grantApprovalForTests(token: string): void {
  const result = approvePending(token);
  if (!result.ok) {
    throw new Error(result.reason);
  }
}

function purgeExpiredTokens(): void {
  const now = Date.now();
  for (const [token, record] of records) {
    if (record.expiresAt < now) {
      records.delete(token);
      if (loadConfig().INFOMANIAK_HUMAN_APPROVAL) {
        clearApproval(token);
      }
    }
  }
}

export function _resetConfirmationTokens(): void {
  records.clear();
}
