import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import { loadConfig } from "./config.js";
import { inspectHttpRequest, loadHttpTransportConfig } from "./runtime/http-guard.js";
import { logger } from "./runtime/logger.js";
import { listToolsForClient, runTool } from "./tool-handler.js";
import { tools } from "./tools/index.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(
  readFileSync(resolve(__dirname, "../package.json"), "utf8"),
) as {
  name: string;
  version: string;
};
const PACKAGE_NAME = pkg.name;
const PACKAGE_VERSION = pkg.version;

export async function startMcpServer(): Promise<void> {
  loadConfig();

  const server = new Server(
    { name: PACKAGE_NAME, version: PACKAGE_VERSION },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: listToolsForClient(tools),
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    return runTool(tools, request.params.name, request.params.arguments);
  });

  const transportMode = (process.env["MCP_TRANSPORT"] ?? "stdio").toLowerCase();
  if (transportMode === "stdio") {
    const transport = new StdioServerTransport();
    await server.connect(transport as Transport);
    logger.info(
      { tools: tools.length, transport: "stdio" },
      `${PACKAGE_NAME} v${PACKAGE_VERSION} ready`,
    );
    return;
  }

  if (transportMode === "http" || transportMode === "streamable-http") {
    const httpConfig = loadHttpTransportConfig();
    if (httpConfig.allowRemote) {
      logger.warn(
        {
          host: httpConfig.bindHost,
          port: httpConfig.bindPort,
          allowedHosts: httpConfig.allowedHosts,
          allowedOrigins: httpConfig.allowedOrigins,
        },
        "MCP_HTTP_ALLOW_REMOTE is enabled; the MCP HTTP transport may be reachable from other hosts",
      );
    }
    const dnsProtection = {
      enableDnsRebindingProtection: true,
      allowedHosts: httpConfig.allowedHosts,
      ...(httpConfig.allowedOrigins.length > 0
        ? { allowedOrigins: httpConfig.allowedOrigins }
        : {}),
    };
    const transport = new StreamableHTTPServerTransport(
      httpConfig.stateful
        ? { sessionIdGenerator: () => randomUUID(), ...dnsProtection }
        : dnsProtection,
    );
    await server.connect(transport as Transport);

    const httpServer = createServer((req, res) => {
      const requestPath = new URL(req.url ?? "/", "http://127.0.0.1").pathname;
      if (requestPath !== httpConfig.path) {
        res.statusCode = 404;
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ error: "Not found" }));
        return;
      }
      const gate = inspectHttpRequest(req, httpConfig);
      if (!gate.ok) {
        res.statusCode = gate.status;
        if (gate.status === 401) {
          res.setHeader("WWW-Authenticate", "Bearer");
        }
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify(gate.body));
        return;
      }
      void transport.handleRequest(req, res);
    });

    httpServer.listen(httpConfig.bindPort, httpConfig.bindHost);
    logger.info(
      {
        tools: tools.length,
        transport: "streamable-http",
        host: httpConfig.bindHost,
        port: httpConfig.bindPort,
        path: httpConfig.path,
        stateful: httpConfig.stateful,
      },
      `${PACKAGE_NAME} v${PACKAGE_VERSION} ready`,
    );
    return;
  }

  throw new Error(`Unknown MCP_TRANSPORT value: ${transportMode}`);
}
