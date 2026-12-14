import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { resolveApprovalDir } from "./data-dir.js";

export interface PendingApproval {
  id: string;
  summary: string;
  expiresAt: number;
  createdAt: number;
}

// Only retain target identifiers on disk. The full plan stays in memory.
function summarizeOperation(fingerprint: string): string {
  try {
    const operation = JSON.parse(fingerprint) as Record<string, unknown>;
    const input = operation["input"] as Record<string, unknown> | undefined;
    const summary: Record<string, string | number> = {};
    for (const key of [
      "tool", "method", "path", "account_id", "user_id", "history_id",
      "mail_hosting_id", "mailbox_name", "hosting_id", "login", "database_name",
      "zone", "domain", "fqdn", "site_id", "drive_id", "file_id", "record_id",
    ]) {
      const value = operation[key] ?? input?.[key];
      if (typeof value === "string" || typeof value === "number") {
        summary[key] = value;
      }
    }
    return JSON.stringify(summary);
  } catch {
    return "Operation details unavailable";
  }
}

export function writePendingApproval({
  fingerprint,
  ...record
}: Omit<PendingApproval, "summary"> & { fingerprint: string }): void {
  const dir = ensureApprovalDir();
  const payload = JSON.stringify({ ...record, summary: summarizeOperation(fingerprint) });
  writeFileSync(pendingPath(dir, record.id), payload, { encoding: "utf8", mode: 0o600 });
}

export function clearApproval(id: string): void {
  if (!isSafeApprovalId(id)) return;
  const dir = resolveApprovalDir();
  rmSync(pendingPath(dir, id), { force: true });
  rmSync(approvedPath(dir, id), { force: true });
}

export function approvePending(id: string): { ok: true } | { ok: false; reason: string } {
  if (!isSafeApprovalId(id)) {
    return { ok: false, reason: "Approval id is not a valid handle." };
  }
  const dir = ensureApprovalDir();
  const pending = readPending(dir, id);
  if (!pending) {
    return { ok: false, reason: `No pending approval found for ${id}.` };
  }
  if (pending.expiresAt < Date.now()) {
    rmSync(pendingPath(dir, id), { force: true });
    return { ok: false, reason: `Pending approval ${id} has expired.` };
  }
  writeFileSync(approvedPath(dir, id), `${Date.now()}\n`, {
    encoding: "utf8",
    mode: 0o600,
  });
  return { ok: true };
}

export function isApprovalGranted(id: string): boolean {
  if (!isSafeApprovalId(id)) {
    return false;
  }
  const dir = resolveApprovalDir();
  try {
    const pending = readPending(dir, id);
    if (!pending || pending.expiresAt < Date.now()) {
      return false;
    }
    readFileSync(approvedPath(dir, id), "utf8");
    return true;
  } catch {
    return false;
  }
}

export function listPendingApprovals(): PendingApproval[] {
  const dir = resolveApprovalDir();
  let names: string[] = [];
  try {
    names = readdirSync(dir);
  } catch {
    return [];
  }
  const pending: PendingApproval[] = [];
  const entries = new Set(names);
  for (const name of names) {
    if (!name.endsWith(".pending.json")) {
      continue;
    }
    const id = name.slice(0, -".pending.json".length);
    if (entries.has(`${id}.approved`)) continue;
    const record = readPending(dir, id);
    if (record && record.expiresAt >= Date.now()) {
      pending.push(record);
    }
  }
  return pending.sort((a, b) => a.createdAt - b.createdAt);
}

function ensureApprovalDir(): string {
  const dir = resolveApprovalDir();
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  return dir;
}

function pendingPath(dir: string, id: string): string {
  return join(dir, `${id}.pending.json`);
}

function approvedPath(dir: string, id: string): string {
  return join(dir, `${id}.approved`);
}

function readPending(dir: string, id: string): PendingApproval | null {
  if (!isSafeApprovalId(id)) {
    return null;
  }
  try {
    const parsed = JSON.parse(readFileSync(pendingPath(dir, id), "utf8")) as PendingApproval;
    if (
      parsed &&
      parsed.id === id &&
      typeof parsed.summary === "string" &&
      typeof parsed.expiresAt === "number"
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function isSafeApprovalId(id: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu.test(
    id,
  );
}
