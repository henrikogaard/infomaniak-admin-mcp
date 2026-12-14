const PUBLIC_PATH_PATTERN = /^(?:\/\d+|\/api\/v4)\/[A-Za-z0-9_/.{}-]+$/u;
const ALLOWED_PUBLIC_PREFIXES = [/^\/\d+\//u, /^\/api\/v4\//u];
const MAX_DECODE_ROUNDS = 5;

export class UnsafeApiPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeApiPathError";
  }
}

/**
 * Decode, reject dot-segments and encoded variants, and require a public
 * API path of the form /<version>/<route> that cannot resolve to /proxy.
 * Used by the generic API tool, which stays on the versioned public namespace.
 */
export function normalizePublicApiPath(path: string): string {
  const canonical = assertSafePublicRequestPath(path);
  if (!PUBLIC_PATH_PATTERN.test(canonical)) {
    throw new UnsafeApiPathError(
      "path must look like /<version>/<route> or /api/v4/<route>, e.g. '/1/profile' or '/api/v4/channels'",
    );
  }
  return canonical;
}

/**
 * Path rules for every public API request: canonicalize, stay on allowed
 * prefixes, and never resolve to manager-private /proxy routes.
 */
export function assertSafePublicRequestPath(path: string): string {
  const canonical = canonicalizePath(path);
  if (canonical === "/proxy" || canonical.startsWith("/proxy/")) {
    throw new UnsafeApiPathError(
      "Manager-private /proxy routes are not reachable through the public API client",
    );
  }
  if (!ALLOWED_PUBLIC_PREFIXES.some((pattern) => pattern.test(canonical))) {
    throw new UnsafeApiPathError(
      "path is outside the allowed public API prefixes (/<version>/... or /api/v4/...)",
    );
  }
  const segments = canonical.split("/").slice(1);
  const routeStart = segments[0] === "api" ? 2 : 1;
  if (segments[routeStart] === "proxy") {
    throw new UnsafeApiPathError(
      "Manager-private /proxy routes are not reachable through the public API client",
    );
  }
  return canonical;
}

/**
 * Decode percent-encoding, reject NUL/backslashes/empty segments, and reject
 * "." / ".." as path components. Used by both public and manager clients.
 */
export function canonicalizePath(path: string): string {
  if (typeof path !== "string" || path.length < 2) {
    throw new UnsafeApiPathError("path must be a non-empty absolute path");
  }
  if (path.includes("\0") || path.includes("\\")) {
    throw new UnsafeApiPathError("path contains illegal characters");
  }
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new UnsafeApiPathError("path must begin with a single '/'");
  }

  const decoded = fullyDecode(path);
  if (decoded.includes("\0") || decoded.includes("\\")) {
    throw new UnsafeApiPathError("path contains illegal characters");
  }
  if (decoded.includes("%")) {
    throw new UnsafeApiPathError("path contains unresolved percent-encoding");
  }
  if (!decoded.startsWith("/") || decoded.startsWith("//")) {
    throw new UnsafeApiPathError("path must begin with a single '/'");
  }

  const parts = decoded.split("/");
  if (parts[0] !== "") {
    throw new UnsafeApiPathError("path must be absolute");
  }
  const segments = parts.slice(1);
  if (segments.length === 0 || segments.some((segment) => segment.length === 0)) {
    throw new UnsafeApiPathError("path contains empty segments");
  }
  for (const segment of segments) {
    if (segment === "." || segment === "..") {
      throw new UnsafeApiPathError("path must not contain dot segments");
    }
  }
  return `/${segments.map((segment) => encodeURIComponent(segment)).join("/")}`;
}

export function assertResolvedUrlMatchesPath(
  url: string,
  expectedOrigin: string,
  expectedPath: string,
): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new UnsafeApiPathError("constructed request URL is invalid");
  }
  if (parsed.origin !== expectedOrigin) {
    throw new UnsafeApiPathError(
      "constructed request URL left the expected API origin",
    );
  }
  let actualPath: string;
  try {
    actualPath = canonicalizePath(parsed.pathname);
  } catch (error) {
    throw new UnsafeApiPathError(
      error instanceof UnsafeApiPathError
        ? error.message
        : "constructed request URL path is not canonical",
    );
  }
  if (actualPath !== expectedPath) {
    throw new UnsafeApiPathError(
      "constructed request URL resolved to a different path than requested",
    );
  }
}

function fullyDecode(path: string): string {
  let current = path;
  for (let round = 0; round < MAX_DECODE_ROUNDS; round += 1) {
    let next: string;
    try {
      next = decodeURIComponent(current.replace(/\+/g, "%2B"));
    } catch {
      throw new UnsafeApiPathError("path contains malformed percent-encoding");
    }
    if (next === current) {
      return current;
    }
    current = next;
  }
  throw new UnsafeApiPathError("path encoding is nested too deeply");
}
