import assert from "node:assert/strict";
import test from "node:test";
import { fetchApi2dModels } from "../discovery.ts";
import { ZERO_COST } from "../models.ts";
import { api2dApiKeyAuth, buildApi2dProvider, validateKeyZeroInference } from "../provider.ts";

test("validateKeyZeroInference handles 200 credit_summary, 401 bad key, and network failures", async () => {
  const okVerdict = await validateKeyZeroInference("fk-test-good", "https://oa.api2d.net", async (url) => {
    assert.equal(url, "https://oa.api2d.net/dashboard/billing/credit_grants");
    return new Response(
      JSON.stringify({ object: "credit_summary", total_available: 1234, expire_at: 1780000000000 }),
      { status: 200 },
    );
  });
  assert.deepEqual(okVerdict, { ok: true, availablePoints: 1234, expireAt: 1780000000000 });

  const badVerdict = await validateKeyZeroInference("fk-test-bad", "https://oa.api2d.net", async () => {
    return new Response(JSON.stringify({ object: "error", code: 40002, message: "bad forward key" }), {
      status: 401,
    });
  });
  assert.equal(badVerdict.ok, false);
  if (!badVerdict.ok) assert.equal(badVerdict.status, 401);

  const netVerdict = await validateKeyZeroInference("fk-test", "https://oa.api2d.net", async () => {
    throw new Error("ECONNREFUSED");
  });
  assert.equal(netVerdict.ok, "unverifiable");
});

test("api2dApiKeyAuth trims credentials, ignores blank stored values, and validates during login", async () => {
  const auth = api2dApiKeyAuth("https://oa.api2d.net", async () => {
    return new Response(JSON.stringify({ total_available: 500 }), { status: 200 });
  });

  const savedEnv = process.env.API2D_API_KEY;
  try {
    process.env.API2D_API_KEY = "  fk-from-env  \n";
    const resolvedEnv = await auth.resolve({
      credential: { type: "api_key", key: "   " },
      ctx: { env: (name: string) => process.env[name] } as never,
      signal: new AbortController().signal,
    });
    assert.equal(resolvedEnv?.auth.apiKey, "fk-from-env");

    const notes: string[] = [];
    const logged = await auth.login!({
      signal: new AbortController().signal,
      notify: (ev) => {
        if ("message" in ev && ev.message) notes.push(ev.message);
      },
      prompt: async () => "  fk-entered-key \n",
    });
    assert.deepEqual(logged, { type: "api_key", key: "fk-entered-key" });
    assert.ok(notes.some((n) => n.includes("500 P")));
  } finally {
    if (savedEnv === undefined) delete process.env.API2D_API_KEY;
    else process.env.API2D_API_KEY = savedEnv;
  }
});

test("api2dApiKeyAuth login rejects invalid key (401)", async () => {
  const auth = api2dApiKeyAuth("https://oa.api2d.net", async () => {
    return new Response("unauthorized", { status: 401 });
  });
  await assert.rejects(
    () =>
      auth.login!({
        signal: new AbortController().signal,
        notify: () => {},
        prompt: async () => "fk-invalid",
      }),
    /rejected the key/i,
  );
});

test("fetchApi2dModels discovery overlay is additive, unknowns-only, excludes non-chat, and never throws", async () => {
  const unknownModels = await fetchApi2dModels(
    "https://oa.api2d.net",
    "anthropic",
    { credential: { type: "api_key", key: "fk-test" } },
    async () =>
      new Response(
        JSON.stringify({
          data: [
            { id: "gpt-4o" }, // already in catalog -> skipped
            { id: "claude-2.1" }, // in SKIP_MODEL_IDS -> skipped
            { id: "dall-e-3" }, // matches EXCLUDED_RE -> skipped
            { id: "text-embedding-3-large" }, // matches EXCLUDED_RE -> skipped
            { id: "gpt-7-mini" }, // unseen openai -> added conservatively
            { id: "claude-6-haiku" }, // unseen claude -> added on anthropic-messages
          ],
        }),
        { status: 200 },
      ),
  );

  assert.deepEqual(
    unknownModels.map((m) => m.id),
    ["gpt-7-mini", "claude-6-haiku"],
  );
  assert.equal(unknownModels[0]?.reasoning, false);
  assert.deepEqual(unknownModels[0]?.cost, ZERO_COST);
  assert.equal(unknownModels[1]?.api, "anthropic-messages");
  assert.equal(unknownModels[1]?.baseUrl, "https://oa.api2d.net/claude");

  // Network error / 401 / missing key never throw
  const onError = await fetchApi2dModels(
    "https://oa.api2d.net",
    "anthropic",
    { credential: { type: "api_key", key: "fk-test" } },
    async () => {
      throw new Error("offline");
    },
  );
  assert.deepEqual(onError, []);

  const onNoKey = await fetchApi2dModels(
    "https://oa.api2d.net",
    "anthropic",
    undefined,
    globalThis.fetch,
    () => undefined,
  );
  assert.deepEqual(onNoKey, []);
});

test("buildApi2dProvider assembles models across both surfaces", () => {
  const stubStream = {} as never;
  const provider = buildApi2dProvider({
    "openai-completions": stubStream,
    "anthropic-messages": stubStream,
  });
  assert.equal(provider.id, "api2d");
  const models = provider.getModels();
  assert.ok(models.some((m) => m.api === "openai-completions"));
  assert.ok(models.some((m) => m.api === "anthropic-messages"));
});
