const ALLOWED_PUBLIC_PREFIXES = [/^\/\d+\//u, /^\/api\/v4\//u];

export class UnsafeApiPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeApiPathError";
  }
}

/** The generic tool takes query parameters separately from the route. */
export function normalizePublicApiPath(path: string): string {
  const canonical = assertSafePublicRequestPath(path);
  if (/[?#;]/u.test(decodeURIComponent(canonical))) {
    throw new UnsafeApiPathError(
      "path must not contain query, fragment, or path parameter delimiters",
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

/** Establish segment boundaries before decoding any public or manager identifier. */
export function canonicalizePath(path: string): string {
  if (typeof path !== "string" || path.length < 2) {
    throw new UnsafeApiPathError("path must be a non-empty absolute path");
  }
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new UnsafeApiPathError("path must begin with a single '/'");
  }
  return "/" + path.slice(1).split("/").map(canonicalizeSegment).join("/");
}

function canonicalizeSegment(raw: string): string {
  if (!raw) {
    throw new UnsafeApiPathError("path contains empty segments");
  }
  let segment: string;
  try {
    segment = decodeURIComponent(raw);
  } catch {
    throw new UnsafeApiPathError("path contains malformed percent-encoding");
  }
  if (segment === "." || segment === "..") {
    throw new UnsafeApiPathError("path must not contain dot segments");
  }
  if (/[/\\\x00-\x1f\x7f]/u.test(segment)) {
    throw new UnsafeApiPathError("path contains illegal characters");
  }
  // A literal percent is data. Another complete escape would be ambiguous.
  if (/%[0-9a-f]{2}/iu.test(segment)) {
    throw new UnsafeApiPathError("path contains nested percent-encoding");
  }
  return encodeURIComponent(segment);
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
