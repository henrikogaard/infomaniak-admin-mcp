import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { resolveApprovalDir } from "./data-dir.js";

export interface PendingApproval {
  id: string;
  fingerprint: string;
  expiresAt: number;
  createdAt: number;
}

export function writePendingApproval(record: PendingApproval): void {
  const dir = ensureApprovalDir();
  const payload = JSON.stringify(record);
  writeFileSync(pendingPath(dir, record.id), payload, { encoding: "utf8", mode: 0o600 });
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
  for (const name of names) {
    if (!name.endsWith(".pending.json")) {
      continue;
    }
    const id = name.slice(0, -".pending.json".length);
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
      typeof parsed.fingerprint === "string" &&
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
