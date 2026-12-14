import { timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";

export interface HttpGuardConfig {
  token: string;
  allowedHosts: string[];
  allowedOrigins: string[];
  bindHost: string;
  bindPort: number;
  allowRemote: boolean;
  path: string;
  stateful: boolean;
}

export type HttpGuardResult =
  | { ok: true }
  | { ok: false; status: number; body: Record<string, string> };

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost", "0:0:0:0:0:0:0:1"]);

export function isLoopbackHost(host: string): boolean {
  const normalized = unwrapHost(host).toLowerCase();
  return LOOPBACK_HOSTS.has(normalized);
}

export function assertLoopbackBind(host: string, allowRemote: boolean): void {
  if (allowRemote) {
    return;
  }
  if (!isLoopbackHost(host)) {
    throw new Error(
      `Refusing to bind HTTP transport to ${host}. ` +
        "HTTP mode listens on loopback only. Set MCP_HTTP_ALLOW_REMOTE=true to override.",
    );
  }
}

export function defaultAllowedHosts(bindHost: string, port: number): string[] {
  const hosts = new Set<string>();
  const add = (host: string): void => {
    hosts.add(hostHeaderValue(host, port));
  };
  add(bindHost);
  if (isLoopbackHost(bindHost)) {
    add("127.0.0.1");
    add("localhost");
    add("::1");
  }
  return [...hosts];
}

export function loadHttpTransportConfig(
  env: NodeJS.ProcessEnv = process.env,
): HttpGuardConfig {
  const bindHost = env["MCP_HTTP_HOST"] ?? "127.0.0.1";
  const bindPort = Number(env["MCP_HTTP_PORT"] ?? "3000");
  if (!Number.isInteger(bindPort) || bindPort < 1 || bindPort > 65_535) {
    throw new Error("MCP_HTTP_PORT must be an integer between 1 and 65535");
  }
  const token = env["MCP_HTTP_TOKEN"]?.trim() ?? "";
  if (token.length < 16) {
    throw new Error(
      "MCP_HTTP_TOKEN is required for HTTP transport and must be at least 16 characters.",
    );
  }
  const allowRemote = parseBool(env["MCP_HTTP_ALLOW_REMOTE"]);
  assertLoopbackBind(bindHost, allowRemote);
  const allowedHostsOverride = parseCsv(env["MCP_HTTP_ALLOWED_HOSTS"]);
  const allowedHosts =
    allowedHostsOverride.length > 0
      ? allowedHostsOverride
      : defaultAllowedHosts(bindHost, bindPort);
  return {
    token,
    allowedHosts,
    allowedOrigins: parseCsv(env["MCP_HTTP_ALLOWED_ORIGINS"]),
    bindHost,
    bindPort,
    allowRemote,
    path: withLeadingSlash(env["MCP_HTTP_PATH"] ?? "/mcp"),
    stateful:
      env["MCP_HTTP_STATELESS"] !== "1" && env["MCP_HTTP_STATELESS"] !== "true",
  };
}

export function inspectHttpRequest(
  req: Pick<IncomingMessage, "headers">,
  config: HttpGuardConfig,
): HttpGuardResult {
  const authorization = headerValue(req.headers, "authorization");
  if (!authorization || !authorization.toLowerCase().startsWith("bearer ")) {
    return unauthorized();
  }
  const presented = authorization.slice("bearer ".length).trim();
  if (!secureEqual(presented, config.token)) {
    return unauthorized();
  }

  const host = headerValue(req.headers, "host");
  if (!host || !config.allowedHosts.includes(host)) {
    return {
      ok: false,
      status: 403,
      body: { error: "Forbidden host" },
    };
  }

  const origin = headerValue(req.headers, "origin");
  if (origin) {
    if (
      config.allowedOrigins.length === 0 ||
      !config.allowedOrigins.includes(origin)
    ) {
      return {
        ok: false,
        status: 403,
        body: { error: "Forbidden origin" },
      };
    }
  }

  return { ok: true };
}

export function parseCsv(value: string | undefined): string[] {
  if (!value) {
    return [];
  }
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export function withLeadingSlash(path: string): string {
  if (!path.startsWith("/")) {
    return `/${path}`;
  }
  return path;
}

function unauthorized(): HttpGuardResult {
  return { ok: false, status: 401, body: { error: "Unauthorized" } };
}

function headerValue(
  headers: IncomingHttpHeaders,
  name: string,
): string | undefined {
  const value = headers[name];
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
}

function unwrapHost(host: string): string {
  if (host.startsWith("[") && host.endsWith("]")) {
    return host.slice(1, -1);
  }
  return host;
}

function hostHeaderValue(host: string, port: number): string {
  const unwrapped = unwrapHost(host);
  if (unwrapped.includes(":")) {
    return `[${unwrapped}]:${port}`;
  }
  return `${unwrapped}:${port}`;
}

function parseBool(value: string | undefined): boolean {
  if (!value) {
    return false;
  }
  return value === "true" || value === "1" || value === "yes";
}

function secureEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  if (leftBuffer.length !== rightBuffer.length) {
    timingSafeEqual(rightBuffer, rightBuffer);
    return false;
  }
  return timingSafeEqual(leftBuffer, rightBuffer);
}
