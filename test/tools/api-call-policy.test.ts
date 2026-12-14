import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { _resetConfigCache } from "../../src/config.js";
import { apiCallTool } from "../../src/tools/api-call.js";

const ORIGINAL_ENV = { ...process.env };

describe("infomaniak_api_call policy", () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    process.env["INFOMANIAK_API_TOKEN"] = "x".repeat(40);
    delete process.env["INFOMANIAK_ALLOW_WRITES"];
    delete process.env["INFOMANIAK_READ_ONLY"];
    _resetConfigCache();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    _resetConfigCache();
  });

  it("rejects write methods while the server is read-only", async () => {
    await expect(
      apiCallTool.handler({
        method: "POST",
        path: "/1/profile",
        body: { hello: "world" },
      }),
    ).rejects.toThrow(/read-only mode/u);
  });

  it("still rejects unsafe paths after writes are enabled", async () => {
    process.env["INFOMANIAK_ALLOW_WRITES"] = "true";
    _resetConfigCache();
    const parsed = apiCallTool.inputSchema.safeParse({
      method: "POST",
      path: "/1/%2e%2e/proxy/x",
    });
    expect(parsed.success).toBe(false);
  });
});
