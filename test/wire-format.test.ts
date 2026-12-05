import assert from "node:assert/strict";
import test from "node:test";
import { normalizeContext, type Context, type ThinkingLevel } from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import { CATALOG } from "../catalog.ts";
import { buildModels, type Api2dModel } from "../models.ts";

const ALL_LEVELS: readonly (ThinkingLevel | undefined)[] = [
  undefined,
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
];

const SAMPLE_CONTEXT = normalizeContext({
  systemPrompt: "You are concise.",
  messages: [{ role: "user", content: "say ok", timestamp: 1 }],
});

async function captureWire(
  model: Api2dModel,
  reasoning: ThinkingLevel | undefined,
): Promise<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> {
  let capturedPayload: unknown;
  let capturedUrl = "";
  let capturedHeaders: Record<string, string> = {};

  const adapter =
    model.api === "anthropic-messages" ? anthropicMessagesApi() : openAICompletionsApi();

  const stream = adapter.streamSimple(model as never, SAMPLE_CONTEXT, {
    apiKey: "fk000000-synthetic-test",
    reasoning,
    maxTokens: 32,
    onPayload: (payload) => {
      capturedPayload = payload;
    },
    fetch: async (input, init) => {
      capturedUrl = typeof input === "string" ? input : (input as Request).url;
      const h = new Headers(init?.headers);
      h.forEach((v, k) => {
        capturedHeaders[k.toLowerCase()] = v;
      });
      throw new Error("wire-capture abort");
    },
  });

  await stream.result().catch(() => {});
  assert.ok(capturedPayload !== undefined, `${model.id} (${String(reasoning)}): onPayload did not fire`);
  return {
    url: capturedUrl,
    headers: capturedHeaders,
    body: JSON.parse(JSON.stringify(capturedPayload)) as Record<string, unknown>,
  };
}

test("Layer 2: entire catalog x all thinking levels produces valid wire payloads", async () => {
  const models = buildModels("https://oa.api2d.net", "anthropic");
  const entryById = new Map(CATALOG.map((e) => [e.id, e]));

  const allowedOpenAIEfforts = new Set(["none", "minimal", "low", "medium", "high", "xhigh", "max"]);

  for (const model of models) {
    const entry = entryById.get(model.id)!;
    let sawPositiveEffort = false;

    for (const level of ALL_LEVELS) {
      const { url, headers, body } = await captureWire(model, level);

      if (model.api === "openai-completions") {
        assert.equal(url, "https://oa.api2d.net/v1/chat/completions", `${model.id}: wrong chat URL`);
        assert.equal(headers["authorization"], "Bearer fk000000-synthetic-test");

        // Compat invariants: no store, no prompt_cache_retention, no prompt_cache_key, system role (not developer)
        assert.equal("store" in body, false, `${model.id}: store must be omitted`);
        assert.equal("prompt_cache_retention" in body, false, `${model.id}: prompt_cache_retention must be omitted`);
        assert.equal("prompt_cache_key" in body, false, `${model.id}: prompt_cache_key must be omitted`);
        assert.equal("max_completion_tokens" in body, false, `${model.id}: must use max_tokens`);
        const expectedMax = model.contextWindow <= 4096 ? 1 : 32;
        assert.equal(body.max_tokens, expectedMax, `${model.id}: max_tokens mismatch`);
        const msgs = body.messages as { role: string }[];
        assert.equal(msgs[0]?.role, "system", `${model.id}: must send system role, not developer`);

        if (entry.thinking.kind === "none" || entry.thinking.kind === "always") {
          assert.equal(
            "reasoning_effort" in body,
            false,
            `${model.id} (${String(level)}): must not send reasoning_effort`,
          );
        } else if (entry.thinking.kind === "effort") {
          if (level === undefined) {
            const expectedOff = entry.thinking.levels.off;
            if (typeof expectedOff === "string") {
              assert.equal(body.reasoning_effort, expectedOff);
            } else {
              assert.equal("reasoning_effort" in body, false);
            }
          } else {
            assert.equal(typeof body.reasoning_effort, "string", `${model.id} (${level}): missing reasoning_effort`);
            assert.ok(
              allowedOpenAIEfforts.has(body.reasoning_effort as string),
              `${model.id}: unexpected effort ${String(body.reasoning_effort)}`,
            );
            sawPositiveEffort = true;
          }
        }
      } else {
        // anthropic-messages (Anthropic SDK may append ?beta=true on adaptive/beta headers)
        assert.match(
          url,
          /^https:\/\/oa\.api2d\.net\/claude\/v1\/messages(\?beta=true)?$/,
          `${model.id}: wrong claude URL`,
        );
        assert.equal(headers["x-api-key"], "fk000000-synthetic-test");
        assert.equal(typeof body.max_tokens, "number");
        assert.ok((body.max_tokens as number) <= model.maxTokens);

        if (entry.thinking.kind === "none") {
          assert.equal("thinking" in body, false, `${model.id}: non-thinking Claude must omit thinking`);
        } else if (level !== undefined) {
          assert.ok(
            body.thinking !== undefined && typeof body.thinking === "object",
            `${model.id} (${level}): L50 positive assertion failed — thinking missing`,
          );
          sawPositiveEffort = true;
        } else {
          // level === undefined (off)
          if (entry.thinking.kind === "anthropic-adaptive" && entry.thinking.levels?.off === null) {
            // Forced thinker (e.g. claude-opus-5-5 / fable-5): must NOT send thinking.type="disabled"
            const t = body.thinking as { type?: string } | undefined;
            assert.notEqual(t?.type, "disabled", `${model.id}: forced thinker must not send disabled`);
          }
        }
      }
    }

    if (entry.thinking.kind === "effort" || entry.thinking.kind === "anthropic-budget" || entry.thinking.kind === "anthropic-adaptive") {
      assert.equal(sawPositiveEffort, true, `${model.id}: L50 failed — never observed positive thinking payload`);
    }
  }
});

test("Layer 2: API2D_CLAUDE_SURFACE=chat routes Claude models to /claude/v1/chat/completions", async () => {
  const models = buildModels("https://oa.api2d.net", "chat");
  const claude = models.find((m) => m.id === "claude-sonnet-4-6")!;
  assert.equal(claude.api, "openai-completions");
  const { url, body } = await captureWire(claude, "high");
  assert.equal(url, "https://oa.api2d.net/claude/v1/chat/completions");
  assert.equal("reasoning_effort" in body, false);
});
