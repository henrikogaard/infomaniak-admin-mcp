import { afterEach, expect, it, vi } from "vitest";
import { listPublicCloudsTool, listPublicCloudAccessesTool } from "../../src/tools/public-cloud.js";
import { listSwissBackupsTool } from "../../src/tools/swiss-backup.js";
import { listDriveFilesTool } from "../../src/tools/drive.js";
import { getDriveStatisticsTool } from "../../src/tools/drive-admin.js";

function mockResult(data: unknown, extra = {}) {
  const request = vi.fn(async (_url: string) =>
    Response.json({ result: "success", data, ...extra }),
  );
  vi.stubGlobal("fetch", request);
  return () => new URL(request.mock.calls[0]![0]);
}

afterEach(() => vi.unstubAllGlobals());

it.each([listPublicCloudsTool, listPublicCloudAccessesTool, listSwissBackupsTool])(
  "$name scopes reads to the selected account",
  async (tool) => {
    const url = mockResult([]);
    await tool.handler(tool.inputSchema.parse({ account_id: 42 }));
    expect(url().searchParams.get("account_id")).toBe("42");
  },
);

it("lists v3 children with a cursor, including files with nullable metadata", async () => {
  const url = mockResult(
    [{ id: 2, name: "folder", type: null, created_at: null, added_at: null, last_modified_at: null }],
    { cursor: "next", has_more: true },
  );
  const args = listDriveFilesTool.inputSchema.parse({ drive_id: 9, cursor: "previous", per_page: 25 });
  const page = await listDriveFilesTool.handler(args);
  expect(url().pathname).toBe("/3/drive/9/files/1/files");
  expect(url().searchParams.get("limit")).toBe("25");
  expect(url().searchParams.get("cursor")).toBe("previous");
  expect(page).toMatchObject({ count: 1, cursor: "next", has_more: true });
});

it("passes a folder ID and enforces the API page size minimum", async () => {
  const url = mockResult([]);
  const args = { drive_id: 9, parent_id: 23 };
  await listDriveFilesTool.handler(listDriveFilesTool.inputSchema.parse(args));
  expect(url().pathname).toBe("/3/drive/9/files/23/files");
  expect(listDriveFilesTool.inputSchema.safeParse({ ...args, per_page: 2 }).success).toBe(false);
});

it("sends a time range, interval and repeated size metrics", async () => {
  const url = mockResult({});
  await getDriveStatisticsTool.handler(getDriveStatisticsTool.inputSchema.parse({
    drive_id: 9, statistic: "sizes",
    query: { from: 1700000000, until: 1700086400, metrics: ["files", "trash"] },
  }));
  expect(url().searchParams.getAll("metrics[]")).toEqual(["files", "trash"]);
  expect(url().searchParams.get("interval")).toBe("24");
  expect(url().searchParams.get("until")).toBe("1700086400");
});
