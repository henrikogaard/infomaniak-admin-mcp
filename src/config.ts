import { isAbsolute } from "node:path";

import { z } from "zod/v3";

import {
  defaultAuditLogPath,
  defaultPasswordFileDir,
} from "./runtime/data-dir.js";

const BooleanEnvSchema = z
  .union([z.boolean(), z.enum(["true", "false", "1", "0", "yes", "no"])])
  .transform((value) => {
    if (typeof value === "boolean") {
      return value;
    }
    return value === "true" || value === "1" || value === "yes";
  });

const CsvEnvSchema = z
  .string()
  .optional()
  .transform((value) =>
    value
      ? value
          .split(",")
          .map((item) => item.trim())
          .filter((item) => item.length > 0)
      : [],
  );

const ConfigSchema = z.object({
  INFOMANIAK_API_TOKEN: z
    .string()
    .min(20, "INFOMANIAK_API_TOKEN looks too short"),

  KCHAT_TEAM_NAME: z.string().optional(),
  KCHAT_TOKEN: z.string().optional(),

  INFOMANIAK_AUTH_MODE: z
    .enum(["auto", "manual", "disabled"])
    .default("disabled"),

  INFOMANIAK_SASESSION: z.string().optional(),

  INFOMANIAK_XSRF_TOKEN: z.string().optional(),

  LOG_LEVEL: z
    .enum(["trace", "debug", "info", "warn", "error", "fatal", "silent"])
    .default("info"),

  CONFIRMATION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(10)
    .max(600)
    .default(60),

  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(60),

  INFOMANIAK_AUDIT_LOG_ENABLED: BooleanEnvSchema.default(true),

  INFOMANIAK_AUDIT_LOG_INCLUDE_READS: BooleanEnvSchema.default(true),

  INFOMANIAK_AUDIT_LOG_PATH: z
    .string()
    .min(1)
    .default(defaultAuditLogPath()),

  INFOMANIAK_READ_ONLY: BooleanEnvSchema.default(true),

  INFOMANIAK_ALLOW_WRITES: BooleanEnvSchema.default(false),

  INFOMANIAK_TOOL_ALLOW: CsvEnvSchema,

  INFOMANIAK_TOOL_DENY: CsvEnvSchema,

  INFOMANIAK_HUMAN_APPROVAL: BooleanEnvSchema.default(false),

  INFOMANIAK_PASSWORD_ENV_ALLOW: CsvEnvSchema,

  INFOMANIAK_PASSWORD_FILE_DIR: z
    .string()
    .refine(isAbsolute, "Use an absolute password file directory")
    .default(defaultPasswordFileDir()),
});

export type Config = z.infer<typeof ConfigSchema>;

let cachedConfig: Config | null = null;

export function loadConfig(): Config {
  if (cachedConfig !== null) {
    return cachedConfig;
  }

  const parsed = ConfigSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
      .join("\n");
    throw new Error(
      [
        "Invalid runtime configuration — required environment variable(s) missing or malformed:",
        issues,
        "",
        "How to set them:",
        "  • MCP client: add them to the `env` block of your MCP server entry.",
        "    See: README.md#environment-variables in this repository.",
        "  • From a shell: export INFOMANIAK_API_TOKEN=... before running the server.",
        "",
        "Get an API token at: https://manager.infomaniak.com/v3/api-token",
      ].join("\n"),
    );
  }

  cachedConfig = parsed.data;
  return cachedConfig;
}

export function _resetConfigCache(): void {
  cachedConfig = null;
}
