import assert from "node:assert/strict";
import test from "node:test";
import {
  isContextOverflow,
  isRetryableAssistantError,
  normalizeContext,
  type AssistantMessage,
} from "@earendil-works/pi-ai";
import { anthropicMessagesApi } from "@earendil-works/pi-ai/api/anthropic-messages.lazy";
import { openAICompletionsApi } from "@earendil-works/pi-ai/api/openai-completions.lazy";
import {
  OVERFLOW_MARKER,
  clarifyAuthError,
  clarifyPointsError,
  clarifyRouteError,
  normalizeOverflowError,
} from "../errors.ts";
import { buildModels } from "../models.ts";

function assistantError(errorMessage: string): AssistantMessage {
  return {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider: "api2d",
    model: "gpt-4o",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "error",
    errorMessage,
    timestamp: Date.now(),
  };
}

// Recorded verbatim gateway error bodies from 2026-12-05 probes (plus synthetic
// overflow / 429 / 524 shapes documented by API2D).
const RECORDED_NON_RETRYABLE = [
  {
    name: "401 bad forward key (40002)",
    status: 401,
    body: `{"object":"error","message":"Unauthorized.1 bad forward key {fk000000-invalid}","code":40002,"requestId":"00000000-0000-4000-8000-000000000011"}`,
    kind: "auth" as const,
  },
  {
    name: "402 insufficient points (40201)",
    status: 402,
    body: `{"object":"error","message":"Not enough points","code":40201,"requestId":"00000000-doc-example"}`,
    kind: "points" as const,
  },
  {
    name: "403 /v1/responses disallowed path (40301)",
    status: 403,
    body: `{"object":"error","message":"Only /v1/chat/completions && /v1/embeddings allowed now , your path {/v1/responses}","code":40301,"requestId":"00000000-0000-4000-8000-000000000012"}`,
    kind: "route" as const,
  },
  {
    name: "400 output token limit (40005)",
    status: 400,
    body: `{"object":"error","message":"Output token limit must not exceed 128000","code":40005,"requestId":"00000000-0000-4000-8000-000000000013"}`,
    kind: "none" as const,
  },
];

test("Layer 3: recorded bodies through real pi-ai adapters preserve retryability and non-overflow", async () => {
  const models = buildModels("https://oa.api2d.net", "anthropic");
  const chatModel = models.find((m) => m.id === "gpt-4o")!;
  const claudeModel = models.find((m) => m.id === "claude-sonnet-4-6")!;

  for (const sample of RECORDED_NON_RETRYABLE) {
    const sChat = openAICompletionsApi().streamSimple(
      chatModel as never,
      normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: 1 }] }),
      {
        apiKey: "fk-test",
        fetch: async () =>
          new Response(sample.body, {
            status: sample.status,
            headers: { "content-type": "application/json" },
          }),
      },
    );
    const rChat = await sChat.result();
    assert.equal(rChat.stopReason, "error", sample.name);
    const rawMsg = rChat.errorMessage ?? "";

    // Before rewrite
    assert.equal(isRetryableAssistantError(assistantError(rawMsg)), false, `${sample.name} raw retryable`);
    assert.equal(isContextOverflow(assistantError(rawMsg), 128_000), false, `${sample.name} raw overflow`);

    // Apply rewrite chain
    assert.equal(normalizeOverflowError(rawMsg), null, `${sample.name} must not match overflow`);
    let rewritten = rawMsg;
    if (sample.kind === "auth") rewritten = clarifyAuthError(rawMsg) ?? rawMsg;
    if (sample.kind === "points") rewritten = clarifyPointsError(rawMsg) ?? rawMsg;
    if (sample.kind === "route") rewritten = clarifyRouteError(rawMsg) ?? rawMsg;

    // After rewrite: S33 — classification must stay identical
    assert.equal(isRetryableAssistantError(assistantError(rewritten)), false, `${sample.name} rewritten retryable`);
    assert.equal(isContextOverflow(assistantError(rewritten), 128_000), false, `${sample.name} rewritten overflow`);

    // Also verify Anthropic adapter composition stays non-retryable & non-overflow
    const sClaude = anthropicMessagesApi().streamSimple(
      claudeModel as never,
      normalizeContext({ messages: [{ role: "user", content: "hi", timestamp: 1 }] }),
      {
        apiKey: "fk-test",
        fetch: async () =>
          new Response(sample.body, {
            status: sample.status,
            headers: { "content-type": "application/json" },
          }),
      },
    );
    const rClaude = await sClaude.result();
    const claudeRaw = rClaude.errorMessage ?? "";
    assert.equal(isRetryableAssistantError(assistantError(claudeRaw)), false, `${sample.name} claude raw retryable`);
    assert.equal(isContextOverflow(assistantError(claudeRaw), 1_000_000), false, `${sample.name} claude raw overflow`);
  }
});

test("Layer 3: 429 and 524 stay retryable and vetoed from overflow", () => {
  const rateLimit = `429: {"object":"error","message":"Too many requests / too many tokens","code":42901}`;
  assert.equal(normalizeOverflowError(rateLimit), null, "429 must be vetoed from overflow");
  assert.equal(isRetryableAssistantError(assistantError(rateLimit)), true);

  const timeout524 = `524: {"object":"error","message":"Gateway timeout","code":524}`;
  assert.equal(normalizeOverflowError(timeout524), null);
  assert.equal(isRetryableAssistantError(assistantError(timeout524)), true);
});

test("Layer 3: overflow normalization triggers pi isContextOverflow and is idempotent", () => {
  const cases = [
    `400: {"object":"error","message":"This model's maximum context length is 128000 tokens.","code":40005}`,
    `400: {"object":"error","message":"输入长度超过上限","code":40005}`,
    `400 prompt is too long: 210000 tokens > 200000 maximum`,
  ];
  for (const raw of cases) {
    const normalized = normalizeOverflowError(raw);
    assert.ok(normalized?.startsWith(OVERFLOW_MARKER), `expected overflow marker for: ${raw}`);
    assert.equal(isContextOverflow(assistantError(normalized!), 128_000), true);
    assert.equal(normalizeOverflowError(normalized!), null, "must be idempotent");
  }
});

test("Layer 3: clarify rewrites are idempotent and preserve requestId", () => {
  const rawAuth = `401: {"object":"error","message":"Unauthorized.1 bad forward key {fk000000}","code":40002,"requestId":"req-99"}`;
  const onceAuth = clarifyAuthError(rawAuth)!;
  assert.ok(onceAuth.includes("req-99"));
  assert.ok(onceAuth.includes("401"));
  assert.equal(clarifyAuthError(onceAuth), undefined);

  const rawPoints = `402: {"object":"error","message":"Not enough points","code":40201,"requestId":"req-88"}`;
  const oncePoints = clarifyPointsError(rawPoints)!;
  assert.ok(oncePoints.includes("req-88"));
  assert.ok(oncePoints.includes("402"));
  assert.equal(clarifyPointsError(oncePoints), undefined);
});
