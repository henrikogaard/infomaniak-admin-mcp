import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

// Install outside the checkout so repository overrides and dev dependencies
// cannot mask problems in the package that npm users actually get.
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const dir = mkdtempSync(join(tmpdir(), "infomaniak-consumer-"));
const filename = execFileSync("npm", ["pack", "--silent", "--pack-destination", dir], {
  encoding: "utf8",
}).trim();
writeFileSync(join(dir, "package.json"), JSON.stringify({ private: true }));
const options = { cwd: dir, stdio: "inherit" };
execFileSync("npm", ["install", "--omit=dev", "--no-audit", join(dir, filename)], options);
execFileSync("npm", ["audit", "--omit=dev"], options);
const lock = JSON.parse(readFileSync(join(dir, "package-lock.json"), "utf8"));
assert.ok(!Object.keys(lock.packages).some((path) => path.endsWith("/chrome-cookies-secure")));

const client = new Client({ name: "package-check", version: pkg.version });
const transport = new StdioClientTransport({
  command: join(dir, "node_modules", ".bin", "infomaniak-admin-mcp"),
  cwd: dir,
  env: {
    HOME: dir,
    PATH: process.env.PATH,
    INFOMANIAK_API_TOKEN: "x".repeat(40),
    LOG_LEVEL: "silent",
  },
});
try {
  await client.connect(transport);
  assert.equal(client.getServerVersion()?.version, pkg.version);
  const { tools } = await client.listTools();
  assert.ok(tools.some((tool) => tool.name === "infomaniak_list_drive_files"));
  assert.ok(!tools.some((tool) => tool.name === "infomaniak_manage_kchat_bot"));
  console.log(`Verified ${pkg.name}@${pkg.version} over stdio (${tools.length} tools)`);
} finally {
  await client.close();
}
