import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import {
  assertLoopbackBind,
  defaultAllowedHosts,
  inspectHttpRequest,
  isLoopbackHost,
  loadHttpTransportConfig,
} from "../../src/runtime/http-guard.js";

const TOKEN = "test-http-token-32chars-minimum";

describe("HTTP transport guard", () => {
  const previous = { ...process.env };

  afterEach(() => {
    process.env = { ...previous };
  });

  it("treats loopback names as loopback and rejects wildcard binds", () => {
    expect(isLoopbackHost("127.0.0.1")).toBe(true);
    expect(isLoopbackHost("::1")).toBe(true);
    expect(isLoopbackHost("localhost")).toBe(true);
    expect(isLoopbackHost("0.0.0.0")).toBe(false);
    expect(() => assertLoopbackBind("0.0.0.0", false)).toThrow(/loopback/u);
    expect(() => assertLoopbackBind("0.0.0.0", true)).not.toThrow();
  });

  it("requires a bearer token before HTTP mode can start", () => {
    delete process.env["MCP_HTTP_TOKEN"];
    expect(() => loadHttpTransportConfig({ ...process.env, MCP_HTTP_TOKEN: undefined })).toThrow(
      /MCP_HTTP_TOKEN/u,
    );
    const config = loadHttpTransportConfig({
      ...process.env,
      MCP_HTTP_TOKEN: TOKEN,
      MCP_HTTP_HOST: "127.0.0.1",
      MCP_HTTP_PORT: "3000",
    });
    expect(config.allowedHosts).toEqual(
      expect.arrayContaining(defaultAllowedHosts("127.0.0.1", 3000)),
    );
  });

  it("rejects missing, wrong, or short bearer tokens", () => {
    const config = loadHttpTransportConfig({
      MCP_HTTP_TOKEN: TOKEN,
      MCP_HTTP_HOST: "127.0.0.1",
      MCP_HTTP_PORT: "3456",
    });
    expect(
      inspectHttpRequest({ headers: { host: "127.0.0.1:3456" } }, config),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      inspectHttpRequest(
        {
          headers: {
            host: "127.0.0.1:3456",
            authorization: "Bearer wrong-token-value-here",
          },
        },
        config,
      ),
    ).toMatchObject({ ok: false, status: 401 });
    expect(
      inspectHttpRequest(
        {
          headers: {
            host: "127.0.0.1:3456",
            authorization: `Bearer ${TOKEN}`,
          },
        },
        config,
      ),
    ).toEqual({ ok: true });
  });

  it("rejects unexpected Host and Origin headers", () => {
    const config = loadHttpTransportConfig({
      MCP_HTTP_TOKEN: TOKEN,
      MCP_HTTP_HOST: "127.0.0.1",
      MCP_HTTP_PORT: "3456",
      MCP_HTTP_ALLOWED_ORIGINS: "http://127.0.0.1:3456",
    });
    expect(
      inspectHttpRequest(
        {
          headers: {
            host: "rebind.example:3456",
            authorization: `Bearer ${TOKEN}`,
          },
        },
        config,
      ),
    ).toMatchObject({ ok: false, status: 403, body: { error: "Forbidden host" } });
    expect(
      inspectHttpRequest(
        {
          headers: {
            host: "127.0.0.1:3456",
            origin: "http://rebind.example",
            authorization: `Bearer ${TOKEN}`,
          },
        },
        config,
      ),
    ).toMatchObject({ ok: false, status: 403, body: { error: "Forbidden origin" } });
    expect(
      inspectHttpRequest(
        {
          headers: {
            host: "127.0.0.1:3456",
            origin: "http://127.0.0.1:3456",
            authorization: `Bearer ${TOKEN}`,
          },
        },
        config,
      ),
    ).toEqual({ ok: true });
  });

  it("rejects Origin when no origin allow-list is configured", () => {
    const config = loadHttpTransportConfig({
      MCP_HTTP_TOKEN: TOKEN,
      MCP_HTTP_HOST: "127.0.0.1",
      MCP_HTTP_PORT: "3456",
    });
    expect(
      inspectHttpRequest(
        {
          headers: {
            host: "127.0.0.1:3456",
            origin: "http://localhost:3456",
            authorization: `Bearer ${TOKEN}`,
          },
        },
        config,
      ),
    ).toMatchObject({ ok: false, status: 403 });
  });
});

describe("HTTP guard on a real listener", () => {
  it("returns 401 without a bearer token and 200-class handling with one", async () => {
    let config: ReturnType<typeof loadHttpTransportConfig> | undefined;
    const server = createServer((req, res) => {
      if (!config) {
        res.statusCode = 500;
        res.end();
        return;
      }
      const gate = inspectHttpRequest(req, config);
      if (!gate.ok) {
        res.statusCode = gate.status;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(gate.body));
        return;
      }
      res.statusCode = 200;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify({ ok: true }));
    });
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", () => resolve());
    });
    const address = server.address() as AddressInfo;
    config = loadHttpTransportConfig({
      MCP_HTTP_TOKEN: TOKEN,
      MCP_HTTP_HOST: "127.0.0.1",
      MCP_HTTP_PORT: String(address.port),
    });
    const base = `http://127.0.0.1:${address.port}/mcp`;
    try {
      const denied = await fetch(base);
      expect(denied.status).toBe(401);
      const allowed = await fetch(base, {
        headers: {
          Authorization: `Bearer ${TOKEN}`,
        },
      });
      expect(allowed.status).toBe(200);
      await expect(allowed.json()).resolves.toEqual({ ok: true });
    } finally {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
  });
});
