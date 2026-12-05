import assert from "node:assert/strict";
import test from "node:test";
import { CATALOG } from "../catalog.ts";
import {
  DEFAULT_ROOT_URL,
  OA_ROOT_URL,
  OPENAI_ROOT_URL,
  ZERO_COST,
  buildModels,
  claudeAnthropicBaseUrl,
  claudeChatBaseUrl,
  entryToModel,
  normalizeRootUrl,
  openaiBaseUrl,
  resolveClaudeSurface,
  resolveRootEndpoint,
  unknownModelToModel,
} from "../models.ts";

test("normalizeRootUrl and endpoint mirror/override resolution", () => {
  assert.equal(normalizeRootUrl("https://oa.api2d.net/"), "https://oa.api2d.net");
  assert.equal(normalizeRootUrl("https://oa.api2d.net/v1/"), "https://oa.api2d.net");
  assert.equal(normalizeRootUrl("https://oa.api2d.net/claude"), "https://oa.api2d.net");

  assert.deepEqual(resolveRootEndpoint(() => undefined), {
    rootUrl: DEFAULT_ROOT_URL,
    recognized: true,
  });
  assert.deepEqual(resolveRootEndpoint((k) => (k === "API2D_MIRROR" ? "openai" : undefined)), {
    rootUrl: OPENAI_ROOT_URL,
    requestedMirror: "openai",
    recognized: true,
  });
  assert.deepEqual(resolveRootEndpoint((k) => (k === "API2D_MIRROR" ? " oa " : undefined)), {
    rootUrl: OA_ROOT_URL,
    requestedMirror: "oa",
    recognized: true,
  });
  // P52: unrecognized mirror falls back with recognized: false
  assert.deepEqual(resolveRootEndpoint((k) => (k === "API2D_MIRROR" ? "badhost" : undefined)), {
    rootUrl: DEFAULT_ROOT_URL,
    requestedMirror: "badhost",
    recognized: false,
  });
  // API2D_BASE_URL wins over API2D_MIRROR
  assert.deepEqual(
    resolveRootEndpoint((k) =>
      k === "API2D_BASE_URL"
        ? "https://proxy.example.com/api2d/v1/"
        : k === "API2D_MIRROR"
          ? "badhost"
          : undefined,
    ),
    { rootUrl: "https://proxy.example.com/api2d", recognized: true },
  );
});

test("resolveClaudeSurface handles defaults, aliases, and P52 unrecognized flag", () => {
  assert.deepEqual(resolveClaudeSurface(() => undefined), { surface: "anthropic", recognized: true });
  assert.deepEqual(resolveClaudeSurface(() => "chat"), {
    surface: "chat",
    requested: "chat",
    recognized: true,
  });
  assert.deepEqual(resolveClaudeSurface(() => "openai-completions"), {
    surface: "chat",
    requested: "openai-completions",
    recognized: true,
  });
  assert.deepEqual(resolveClaudeSurface(() => "bogus"), {
    surface: "anthropic",
    requested: "bogus",
    recognized: false,
  });
});

test("per-surface baseUrl pinning for OpenAI vs Claude (anthropic & chat downgrade)", () => {
  const root = "https://oa.api2d.net";
  assert.equal(openaiBaseUrl(root), "https://oa.api2d.net/v1");
  assert.equal(claudeAnthropicBaseUrl(root), "https://oa.api2d.net/claude");
  assert.equal(claudeChatBaseUrl(root), "https://oa.api2d.net/claude/v1");

  const gpt = CATALOG.find((e) => e.id === "gpt-5.4")!;
  const claude = CATALOG.find((e) => e.id === "claude-sonnet-4-6")!;

  const gptModel = entryToModel(gpt, root, "anthropic");
  assert.equal(gptModel.api, "openai-completions");
  assert.equal(gptModel.baseUrl, "https://oa.api2d.net/v1");

  const claudeAnthropic = entryToModel(claude, root, "anthropic");
  assert.equal(claudeAnthropic.api, "anthropic-messages");
  assert.equal(claudeAnthropic.baseUrl, "https://oa.api2d.net/claude");
  assert.equal(claudeAnthropic.reasoning, true);

  const claudeChat = entryToModel(claude, root, "chat");
  assert.equal(claudeChat.api, "openai-completions");
  assert.equal(claudeChat.baseUrl, "https://oa.api2d.net/claude/v1");
  assert.equal(claudeChat.reasoning, false);
});

test("unknownModelToModel assigns conservative caps, reasoning:false, and zero cost", () => {
  const m1 = unknownModelToModel("gpt-7-preview", "https://oa.api2d.net");
  assert.equal(m1.api, "openai-completions");
  assert.equal(m1.baseUrl, "https://oa.api2d.net/v1");
  assert.equal(m1.reasoning, false);
  assert.equal(m1.thinkingLevelMap, undefined);
  assert.deepEqual(m1.cost, ZERO_COST);
  assert.equal(m1.contextWindow, 32_768);
  assert.equal(m1.maxTokens, 4_096);

  const m2 = unknownModelToModel("claude-6-sonnet", "https://oa.api2d.net", "anthropic");
  assert.equal(m2.api, "anthropic-messages");
  assert.equal(m2.baseUrl, "https://oa.api2d.net/claude");
  assert.deepEqual(m2.input, ["text", "image"]);
  assert.equal(m2.reasoning, false);
  assert.equal(m2.thinkingLevelMap, undefined);

  const all = buildModels("https://oa.api2d.net", "anthropic");
  assert.equal(all.filter((m) => m.api === "anthropic-messages").length > 0, true);
  assert.equal(all.filter((m) => m.api === "openai-completions").length > 0, true);
});
