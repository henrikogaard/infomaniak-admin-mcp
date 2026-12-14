import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { _resetConfigCache } from "../../src/config.js";
import { _resetConfirmationTokens } from "../../src/runtime/confirmation-store.js";
import { tools } from "../../src/tools/index.js";
import type { ToolDefinition } from "../../src/tools/types.js";

const ORIGINAL_ENV = { ...process.env };
const ORIGINAL_FETCH = globalThis.fetch;

function toolNamed(name: string): ToolDefinition {
  const tool = tools.find((candidate) => candidate.name === name);
  if (!tool) {
    throw new Error(`Tool ${name} is not registered`);
  }
  return tool;
}

describe("password-source confirmation binding", () => {
  beforeEach(() => {
    process.env = { ...ORIGINAL_ENV };
    process.env["INFOMANIAK_API_TOKEN"] = "x".repeat(40);
    process.env["INFOMANIAK_PASSWORD_ENV_ALLOW"] = "PLAN_PASSWORD,SWAPPED_PASSWORD";
    process.env["PLAN_PASSWORD"] = "PlanPass1!";
    process.env["SWAPPED_PASSWORD"] = "SwapPass1!";
    globalThis.fetch = vi.fn(async () => {
      throw new Error("Unexpected network request");
    });
    _resetConfigCache();
    _resetConfirmationTokens();
  });

  afterEach(() => {
    process.env = { ...ORIGINAL_ENV };
    globalThis.fetch = ORIGINAL_FETCH;
    _resetConfigCache();
    _resetConfirmationTokens();
  });

  it.each([
    {
      toolName: "infomaniak_create_mailbox",
      params: { mail_hosting_id: 12, mailbox_name: "security" },
    },
    {
      toolName: "infomaniak_create_hosting_user",
      params: {
        hosting_id: 34,
        login: "security",
        connection_type: "ftp",
        home_directory: "/sites/security",
      },
    },
  ])("rejects a swapped password source for $toolName", async ({ toolName, params }) => {
    const tool = toolNamed(toolName);
    const plan = (await tool.handler({
      ...params,
      password_env: "PLAN_PASSWORD",
    })) as { confirmation_token: string };

    await expect(
      tool.handler({
        ...params,
        password_env: "SWAPPED_PASSWORD",
        confirmation_token: plan.confirmation_token,
      }),
    ).rejects.toThrow(/doesn't match the parameters/u);
  });

  it("binds mailbox description while preserving a matching apply", async () => {
    const requests: Array<{ body: unknown }> = [];
    globalThis.fetch = vi.fn(async (_input, init) => {
      requests.push({ body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify({ result: "success", data: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const tool = toolNamed("infomaniak_create_mailbox");
    const plan = (await tool.handler({
      mail_hosting_id: 12,
      mailbox_name: "security",
      description: "approved description",
      password_env: "PLAN_PASSWORD",
    })) as { confirmation_token: string };

    await expect(
      tool.handler({
        mail_hosting_id: 12,
        mailbox_name: "security",
        description: "swapped description",
        password_env: "PLAN_PASSWORD",
        confirmation_token: plan.confirmation_token,
      }),
    ).rejects.toThrow(/doesn't match the parameters/u);

    const secondPlan = (await tool.handler({
      mail_hosting_id: 12,
      mailbox_name: "security",
      description: "approved description",
      password_env: "PLAN_PASSWORD",
    })) as { confirmation_token: string };
    const applied = (await tool.handler({
      mail_hosting_id: 12,
      mailbox_name: "security",
      description: "approved description",
      password_env: "PLAN_PASSWORD",
      confirmation_token: secondPlan.confirmation_token,
    })) as { status: string };

    expect(applied.status).toBe("applied");
    expect(requests).toEqual([
      {
        body: {
          mailbox_name: "security",
          password: "PlanPass1!",
          description: "approved description",
        },
      },
    ]);
  });
});
