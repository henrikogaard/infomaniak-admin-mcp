#!/usr/bin/env node

import { dispatchCli } from "./cli.js";

const cliExit = dispatchCli(process.argv.slice(2));
if (cliExit !== null) {
  process.exit(cliExit);
}

try {
  const { startMcpServer } = await import("./server.js");
  await startMcpServer();
} catch (err: unknown) {
  try {
    const { logger } = await import("./runtime/logger.js");
    logger.fatal({ err }, "Fatal startup error");
  } catch {
    process.stderr.write(
      `${err instanceof Error ? err.stack ?? err.message : String(err)}\n`,
    );
  }
  process.exit(1);
}
