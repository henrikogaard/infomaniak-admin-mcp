import { describe, expect, it } from "vitest";

import {
  UnsafeApiPathError,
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
