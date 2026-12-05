/**
 * Bounded live verification script against API2D.com.
 *
 * Reads credentials from `API2D_API_KEY` or `./secret.env` (`KEY=...`),
 * NEVER from hardcoded strings. Kept separate from `npm test` (offline).
 *
 * Usage:
 *   npm run live
 *   # or: node --experimental-strip-types live/check.ts
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { normalizeContext, type Tool } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { fetchApi2dModels } from "../discovery.ts";
import { buildModels, resolveClaudeSurface, resolveRootUrl } from "../models.ts";
import { validateKeyZeroInference } from "../provider.ts";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@earendil-works/pi-ai") {
      return next("@earendil-works/pi-ai/compat", context);
    }
    return next(specifier, context);
  },
});

function loadKey(): string {
  const fromEnv = process.env.API2D_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  if (existsSync("secret.env")) {
    const raw = readFileSync("secret.env", "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const m = line.match(/^(?:API2D_API_KEY|KEY)\s*=\s*(.+)$/);
      if (m?.[1]?.trim()) return m[1].trim().replace(/^["']|["']$/g, "");
    }
  }
  throw new Error("Missing API2D_API_KEY (or KEY=... in ./secret.env)");
}

async function main() {
  const apiKey = loadKey();
  const rootUrl = resolveRootUrl();
  const claudeSurface = resolveClaudeSurface().surface;
  const { anthropicMessagesApi, openAICompletionsApi } = await import("@earendil-works/pi-ai");

  console.log(`[live] rootUrl=${rootUrl} claudeSurface=${claudeSurface}`);

  // 1. $0 auth oracle: valid + invalid key
  const valid = await validateKeyZeroInference(apiKey, rootUrl);
  assert.equal(valid.ok, true, `expected valid key, got ${JSON.stringify(valid)}`);
  const pointsBefore = valid.availablePoints;
  console.log(`[live] credit_grants valid key -> balance: ${pointsBefore} P`);

  const invalid = await validateKeyZeroInference("fk000000-invalid", rootUrl);
  assert.equal(invalid.ok, false, `expected invalid key rejection, got ${JSON.stringify(invalid)}`);
  if (!invalid.ok) assert.equal(invalid.status, 401);
  console.log(`[live] credit_grants invalid key -> HTTP 401 (confirmed)`);

  // 2. $0 additive discovery
  const extras = await fetchApi2dModels(rootUrl, claudeSurface, {
    credential: { type: "api_key", key: apiKey },
  });
  console.log(`[live] /v1/models discovery extras: ${extras.length} (${extras.map((m) => m.id).join(", ") || "none"})`);

  const models = buildModels(rootUrl, claudeSurface);
  const gptMini = models.find((m) => m.id === "gpt-4o-mini")!;
  const claudeHaiku = models.find((m) => m.id === "claude-haiku-4-5")!;
  const o4Mini = models.find((m) => m.id === "o4-mini")!;
  assert.ok(gptMini && claudeHaiku && o4Mini);

  // 3. OpenAI-completions text stream
  const openaiStream = openAICompletionsApi().streamSimple(
    gptMini as never,
    normalizeContext({
      messages: [{ role: "user", content: "Reply with exactly: OK", timestamp: Date.now() }],
    }),
    { apiKey, maxTokens: 16 },
  );
  const openaiRes = await openaiStream.result();
  assert.equal(openaiRes.stopReason === "stop" || openaiRes.stopReason === "length", true, openaiRes.errorMessage);
  console.log(
    `[live] gpt-4o-mini (/v1/chat/completions): stop=${openaiRes.stopReason} text=${JSON.stringify(
      openaiRes.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join(""),
    )} tokens=${openaiRes.usage.totalTokens}`,
  );

  // 4. Anthropic-messages text stream
  const claudeStream = anthropicMessagesApi().streamSimple(
    claudeHaiku as never,
    normalizeContext({
      messages: [{ role: "user", content: "Reply with exactly: OK", timestamp: Date.now() }],
    }),
    { apiKey, maxTokens: 16 },
  );
  const claudeRes = await claudeStream.result();
  assert.equal(claudeRes.stopReason === "stop" || claudeRes.stopReason === "length", true, claudeRes.errorMessage);
  console.log(
    `[live] claude-haiku-4-5 (/claude/v1/messages): stop=${claudeRes.stopReason} text=${JSON.stringify(
      claudeRes.content.map((c) => (c.type === "text" ? c.text : `[${c.type}]`)).join(""),
    )} tokens=${claudeRes.usage.totalTokens}`,
  );

  // 5. Tool call roundtrip on gpt-4o-mini
  const echoTool: Tool = {
    name: "echo_tag",
    description: "Echo a short tag back to confirm tool execution.",
    parameters: Type.Object({ tag: Type.String() }),
  };
  const toolStream = openAICompletionsApi().streamSimple(
    gptMini as never,
    normalizeContext({
      tools: [echoTool],
      messages: [
        { role: "user", content: 'Call echo_tag with tag="pi2d".', timestamp: Date.now() },
      ],
    }),
    { apiKey, maxTokens: 64 },
  );
  const toolRes = await toolStream.result();
  const toolCall = toolRes.content.find((c) => c.type === "toolCall");
  assert.ok(toolCall, `expected toolCall, got ${JSON.stringify(toolRes.content)} (${toolRes.errorMessage})`);
  console.log(`[live] gpt-4o-mini toolCall: ${toolCall.name}(${JSON.stringify(toolCall.arguments)})`);

  // 6. Reasoning effort smoke on o4-mini
  const reasonStream = openAICompletionsApi().streamSimple(
    o4Mini as never,
    normalizeContext({
      messages: [{ role: "user", content: "What is 2+2? Reply with the number.", timestamp: Date.now() }],
    }),
    { apiKey, maxTokens: 128, reasoning: "low" },
  );
  const reasonRes = await reasonStream.result();
  assert.equal(reasonRes.stopReason === "stop" || reasonRes.stopReason === "length", true, reasonRes.errorMessage);
  console.log(
    `[live] o4-mini (reasoning=low): stop=${reasonRes.stopReason} tokens=${reasonRes.usage.totalTokens}`,
  );

  // 7. Final balance check
  const after = await validateKeyZeroInference(apiKey, rootUrl);
  if (after.ok === true && pointsBefore !== undefined && after.availablePoints !== undefined) {
    console.log(
      `[live] balance after: ${after.availablePoints} P (spent ${pointsBefore - after.availablePoints} P)`,
    );
  }
}

main().catch((err) => {
  console.error("[live] FAILED:", err);
  process.exit(1);
});
