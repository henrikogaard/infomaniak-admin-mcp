import { z } from "zod/v3";

import { PublicApiClient } from "../infomaniak/client.js";

import { defineTool } from "./types.js";

const DriveSchema = z.object({
  id: z.number(),
  name: z.string(),
  size: z.number().optional(),
  used_size: z.number().optional(),
  users_count: z.number().optional(),
  users_quota: z.number().optional(),
  in_maintenance: z.boolean().optional(),
  product_id: z.number().optional(),
  account_id: z.number().optional(),
});

const DriveFileSchema = z.object({
  id: z.number(),
  name: z.string(),
  type: z.string().nullable(),
  status: z.string().optional(),
  visibility: z.string().optional(),
  drive_id: z.number().optional(),
  depth: z.number().optional(),
  parent_id: z.number().nullable().optional(),
  created_by: z.number().nullable().optional(),
  created_at: z.number().nullish(),
  added_at: z.number().nullish(),
  last_modified_at: z.number().nullish(),
  color: z.string().nullable().optional(),
});

// list_drives

const ListDrivesInput = z.object({
  account_id: z
    .number()
    .int()
    .positive()
    .optional()
    .describe(
      "Organization/account ID. Optional: defaults to the first account the token has access to. Discover via infomaniak_overview.",
    ),
});

const ListDrivesOutput = z.object({
  account_id: z.number(),
  count: z.number(),
  drives: z.array(DriveSchema),
});

export const listDrivesTool = defineTool({
  name: "infomaniak_list_drives",
  description: "List every kDrive the account has access to.",
  inputSchema: ListDrivesInput,
  outputSchema: ListDrivesOutput,
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: true,
  },
  handler: async (input) => {
    const { defaultAccountId } = await import("../runtime/account-cache.js");
    const accountId = input.account_id ?? (await defaultAccountId());
    if (accountId === null) {
      throw new Error(
        "No account_id provided and the token reaches no accounts. Use infomaniak_overview to list available accounts.",
      );
    }
    const client = new PublicApiClient();
    const drives = await client.request<Array<unknown>>("GET", `/2/drive`, {
      query: { account_id: accountId },
    });
    const parsed = drives.map((d) => DriveSchema.parse(d));
    return {
      account_id: accountId,
      count: parsed.length,
      drives: parsed,
    };
  },
});

// list_drive_files

const ListDriveFilesInput = z.object({
  drive_id: z.number().int().positive(),
  parent_id: z
    .number()
    .int()
    .nonnegative()
    .optional()
    .describe("Folder id to list inside. Omit to list the drive's root."),
  per_page: z.number().int().min(5).max(1000).default(50),
  cursor: z.string().min(1).optional().describe("Cursor from the previous response."),
  page: z.literal(1).optional().describe("Only page 1 is supported. Use cursor for subsequent pages."),
});

const ListDriveFilesOutput = z.object({
  drive_id: z.number(),
  cursor: z.string().nullish(),
  has_more: z.boolean(),
  per_page: z.number(),
  count: z.number(),
  files: z.array(DriveFileSchema),
});

export const listDriveFilesTool = defineTool({
  name: "infomaniak_list_drive_files",
  description:
    "List files and subfolders of a kDrive root or a specific folder. Use per_page (5–1000) and pass the returned cursor for subsequent pages.",
  inputSchema: ListDriveFilesInput,
  outputSchema: ListDriveFilesOutput,
  annotations: {
    readOnlyHint: true,
    idempotentHint: true,
    openWorldHint: true,
  },
  handler: async (input) => {
    const client = new PublicApiClient();
    const path = `/3/drive/${input.drive_id}/files/${input.parent_id ?? 1}/files`;
    const page = await client.request<{
      data: unknown[];
      cursor?: string | null;
      has_more?: boolean;
    }>("GET", path, {
      query: { limit: input.per_page, cursor: input.cursor },
      includeEnvelope: true,
    });
    const parsed = page.data.map((f) => DriveFileSchema.parse(f));
    return {
      drive_id: input.drive_id,
      cursor: page.cursor,
      has_more: page.has_more ?? Boolean(page.cursor),
      per_page: input.per_page,
      count: parsed.length,
      files: parsed,
    };
  },
});
