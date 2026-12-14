import { describe, expect, it } from "vitest";

import {
  UnsafeApiPathError,
  assertResolvedUrlMatchesPath,
  assertSafePublicRequestPath,
  canonicalizePath,
  normalizePublicApiPath,
} from "../../src/runtime/public-api-path.js";
import { apiCallTool } from "../../src/tools/api-call.js";

describe("public API path normalization", () => {
  it("accepts versioned public routes including hostname-like segments", () => {
    expect(normalizePublicApiPath("/1/profile")).toBe("/1/profile");
    expect(normalizePublicApiPath("/2/zones/example.com/records")).toBe(
      "/2/zones/example.com/records",
    );
  });

  it.each([
    "/1/mail_hostings/1/mailboxes/alice%40example.com",
    "/api/v4/users/alice%2Bops%40example.com",
    "/1/groups/50%25",
    "/1/groups/Gr%C3%BCn%20Team",
  ])("preserves a valid identifier in %s", (path) => {
    const parsed = apiCallTool.inputSchema.parse({ method: "GET", path });
    expect(parsed.path).toBe(path);
    expect(assertSafePublicRequestPath(parsed.path)).toBe(path);
    const origin = "https://api.infomaniak.com";
    assertResolvedUrlMatchesPath(new URL(parsed.path, origin).href, origin, path);
  });

  it("preserves an encoded literal percent in a manager path", () => {
    const path = "/proxy/1/groups/50%25-off";
    expect(canonicalizePath(path)).toBe(path);
    const origin = "https://manager.infomaniak.com";
    assertResolvedUrlMatchesPath(new URL(path, origin).href, origin, path);
  });

  it("rejects malformed escapes, ambiguous encodings and route delimiters", () => {
    const rejected = [
      "bad%", "bad%2", "a%2Fb", "a%252Fb", "a%5Cb", "a%00b",
      "a?b", "a#b", "a;b", "a%3Fb", "a%23b", "a%3Bb",
    ];
    for (const segment of rejected) {
      expect(() => normalizePublicApiPath(`/1/groups/${segment}`), segment).toThrow(
        UnsafeApiPathError,
      );
    }
  });

  it("rejects dot segments and encoded variants", () => {
    const rejected = [
      "/1/../proxy/x",
      "/1/foo/./bar",
      "/1/%2e%2e/proxy/x",
      "/1/%2E%2E/proxy/x",
      "/1/%252e%252e/proxy/x",
      "/1/foo%2f%2e%2e%2fproxy/x",
      "//api.example/1/profile",
      "/1/foo\\bar",
      "/proxy/2/profile",
      "/1/proxy/secret",
      "/api/v4/proxy/example",
    ];
    for (const path of rejected) {
      expect(() => normalizePublicApiPath(path), path).toThrow(UnsafeApiPathError);
    }
  });

  it("rejects empty segments and protocol-relative paths", () => {
    expect(() => canonicalizePath("/1//profile")).toThrow(UnsafeApiPathError);
    expect(() => canonicalizePath("//evil.example/1/profile")).toThrow(
      UnsafeApiPathError,
    );
  });

  it("allows typed-tool prefixes including /api/v4 and email path segments", () => {
    expect(assertSafePublicRequestPath("/api/v4/channels")).toBe(
      "/api/v4/channels",
    );
    expect(normalizePublicApiPath("/api/v4/channels")).toBe(
      "/api/v4/channels",
    );
    expect(
      assertSafePublicRequestPath(
        "/1/mail_hostings/1/mailboxes/info/forwarding_addresses/old@example.net",
      ),
    ).toBe(
      "/1/mail_hostings/1/mailboxes/info/forwarding_addresses/old%40example.net",
    );
  });

  it("is enforced by infomaniak_api_call input validation", () => {
    const parsed = apiCallTool.inputSchema.safeParse({
      method: "GET",
      path: "/1/../proxy/x",
    });
    expect(parsed.success).toBe(false);
  });
});
