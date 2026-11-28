import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { discover, fetchUsage } from "./usage.js";

async function piHome(auth: unknown): Promise<NodeJS.ProcessEnv> {
  const dir = await mkdtemp(join(tmpdir(), "pi-usage-"));
  await writeFile(join(dir, "auth.json"), JSON.stringify(auth));
  return { PI_CODING_AGENT_DIR: dir };
}

const scope = { kind: "global" } as const;

test("discovers the API-key logins that have a balance endpoint", async () => {
  const env = await piHome({
    deepseek: { type: "api_key", key: "ds-key" },
    "moonshotai-cn": { type: "api_key", key: "ms-key" },
    anthropic: { type: "oauth", access: "x" },
    openai: { type: "api_key", key: "ignored: no balance endpoint" },
  });
  expect(await discover(scope, env)).toEqual([
    {
      key: "deepseek",
      label: "DeepSeek",
      harness: "Pi",
      provider: "pi",
      input: { provider: "deepseek" },
    },
    {
      key: "moonshotai-cn",
      label: "Moonshot (CN)",
      harness: "Pi",
      provider: "pi",
      input: { provider: "moonshotai-cn" },
    },
  ]);
  expect(await discover({ kind: "session", provider: "pi", env: {} }, env)).toEqual([]);
});

test("finds nothing when Pi has no auth file", async () => {
  expect(await discover(scope, { PI_CODING_AGENT_DIR: join(tmpdir(), "no-such-pi-dir") })).toEqual(
    [],
  );
});

test("reports DeepSeek balances per currency", async () => {
  const env = await piHome({ deepseek: { type: "api_key", key: "ds-key" } });
  const report = await fetchUsage(
    { provider: "deepseek" },
    async (url, init) => {
      expect(url).toBe("https://api.deepseek.com/user/balance");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer ds-key");
      return Response.json({
        is_available: true,
        balance_infos: [
          {
            currency: "CNY",
            total_balance: "110.00",
            granted_balance: "10.00",
            topped_up_balance: "100.00",
          },
        ],
      });
    },
    env,
  );
  expect(report).toEqual({
    status: "available",
    windows: [],
    details: [
      { id: "balance:CNY", label: "Balance", value: "¥110.00", tone: "ok" },
      { id: "granted:CNY", label: "Granted", value: "¥10.00" },
      { id: "topped_up:CNY", label: "Topped up", value: "¥100.00" },
    ],
  });
});

test("flags an empty DeepSeek balance", async () => {
  const env = await piHome({ deepseek: { type: "api_key", key: "ds-key" } });
  const report = await fetchUsage(
    { provider: "deepseek" },
    async () =>
      Response.json({
        is_available: false,
        balance_infos: [
          {
            currency: "USD",
            total_balance: "0.00",
            granted_balance: "0.00",
            topped_up_balance: "0.00",
          },
        ],
      }),
    env,
  );
  expect(report).toMatchObject({
    details: [
      { id: "balance:USD", value: "$0.00", tone: "danger" },
      expect.anything(),
      expect.anything(),
    ],
  });
});

test("reports Moonshot balances in yuan", async () => {
  const env = await piHome({ "moonshotai-cn": { type: "api_key", key: "ms-key" } });
  const report = await fetchUsage(
    { provider: "moonshotai-cn" },
    async (url, init) => {
      expect(url).toBe("https://api.moonshot.cn/v1/users/me/balance");
      expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer ms-key");
      return Response.json({
        code: 0,
        data: { available_balance: 49.58, voucher_balance: 46.58, cash_balance: 3 },
        status: true,
      });
    },
    env,
  );
  expect(report).toEqual({
    status: "available",
    windows: [],
    details: [
      { id: "balance:CNY", label: "Balance", value: "¥49.58", tone: "ok" },
      { id: "cash:CNY", label: "Cash", value: "¥3.00" },
      { id: "voucher:CNY", label: "Voucher", value: "¥46.58" },
    ],
  });
});

test("reports a rejected key without the upstream body", async () => {
  const env = await piHome({ deepseek: { type: "api_key", key: "bad" } });
  const report = await fetchUsage(
    { provider: "deepseek" },
    async () => new Response("secret upstream text", { status: 401 }),
    env,
  );
  expect(report).toEqual({ status: "unavailable", problem: { kind: "rejected", status: 401 } });
});

test("says so when the key is not stored in the auth file", async () => {
  const env = await piHome({ deepseek: { type: "api_key", key: "!pass show deepseek" } });
  const report = await fetchUsage({ provider: "deepseek" }, async () => Response.json({}), env);
  expect(report).toMatchObject({ status: "unavailable", problem: { kind: "no_quota" } });
});
