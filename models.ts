/**
 * Catalog → pi `Model` conversion and endpoint/surface switches for API2D.
 *
 * Non-inferable gateway facts encoded here:
 *
 *  1. Two surfaces on one root host:
 *       - OpenAI / Gemini / Grok → `{root}/v1` (`openai-completions`)
 *       - Claude                 → `{root}/claude` (`anthropic-messages`, default)
 *         or `{root}/claude/v1` (`openai-completions` when `API2D_CLAUDE_SURFACE=chat`)
 *     `/v1/responses` was probed 2026-12-05 and answered 403 `40301`
 *     ("Only /v1/chat/completions && /v1/embeddings allowed now"), so it is
 *     not registered.
 *
 *  2. Pricing unit: API2D bills in Points (`P`, ~1.5x official provider rates,
 *     1P minimum per call, 24h identical-body cache free). Because USD/P rate
 *     depends on the user's top-up tier, pi's `ModelCost` stays all-zeros with
 *     an explanatory `priceNote` (pitfalls C25 — never invent a USD rate).
 *
 *  3. Compat pinning: `oa.api2d.net` matches none of pi's auto-detection
 *     branches, so OpenAI and Anthropic compat flags are pinned explicitly.
 */

import type {
  AnthropicMessagesCompat,
  Model,
  ModelCost,
  OpenAICompletionsCompat,
} from "@earendil-works/pi-ai";
import {
  CATALOG,
  POINTS_PRICE_NOTE,
  type CatalogEntry,
  type GatewayApi,
} from "./catalog.ts";

export type { GatewayApi } from "./catalog.ts";

export const PROVIDER_ID = "api2d";

/** Primary mirror used in API2D's Apifox docs and QuickLinks (avoids `openai` substring). */
export const OA_ROOT_URL = "https://oa.api2d.net";
/** Official primary domain (probed 200 OK on credit_grants 2026-12-05). */
export const OPENAI_ROOT_URL = "https://openai.api2d.net";
export const DEFAULT_ROOT_URL = OA_ROOT_URL;

export const API_KEYS_URL = "https://api2d.com/";
export const DOCS_URL = "https://api2d.com/doc/doc";

export const API_KEY_ENV_VAR = "API2D_API_KEY";
export const BASE_URL_ENV_VAR = "API2D_BASE_URL";
export const MIRROR_ENV_VAR = "API2D_MIRROR";
export const CLAUDE_SURFACE_ENV_VAR = "API2D_CLAUDE_SURFACE";

export type ClaudeSurface = "anthropic" | "chat";

type EnvReader = (name: string) => string | undefined;

const processEnv: EnvReader = (name) =>
  typeof process !== "undefined" ? process.env?.[name] : undefined;

/** Strip trailing slashes and a trailing `/v1` or `/claude` suffix to obtain the gateway root. */
export function normalizeRootUrl(raw: string): string {
  return raw
    .trim()
    .replace(/\/+$/, "")
    .replace(/\/(?:v1|claude)$/i, "");
}

/**
 * Resolve the API2D root host (`https://oa.api2d.net` or `https://openai.api2d.net`).
 * `API2D_BASE_URL` wins over `API2D_MIRROR`. Unrecognized mirror values fail open
 * to `DEFAULT_ROOT_URL` with `recognized: false` so `index.ts` can warn (P52).
 */
export function resolveRootEndpoint(env: EnvReader = processEnv): {
  rootUrl: string;
  requestedMirror?: string;
  recognized: boolean;
} {
  const override = env(BASE_URL_ENV_VAR)?.trim();
  if (override) {
    const normalized = normalizeRootUrl(override);
    if (normalized) return { rootUrl: normalized, recognized: true };
  }
  const mirrorRaw = env(MIRROR_ENV_VAR)?.trim();
  if (!mirrorRaw) return { rootUrl: DEFAULT_ROOT_URL, recognized: true };
  const lowered = mirrorRaw.toLowerCase();
  if (lowered === "oa") return { rootUrl: OA_ROOT_URL, requestedMirror: mirrorRaw, recognized: true };
  if (lowered === "openai") return { rootUrl: OPENAI_ROOT_URL, requestedMirror: mirrorRaw, recognized: true };
  return { rootUrl: DEFAULT_ROOT_URL, requestedMirror: mirrorRaw, recognized: false };
}

export function resolveRootUrl(env: EnvReader = processEnv): string {
  return resolveRootEndpoint(env).rootUrl;
}

/**
 * Resolve which wire protocol handles Claude models (`anthropic` = `/claude/v1/messages`,
 * `chat` = `/claude/v1/chat/completions`). Unrecognized values fail open to `anthropic`
 * and report `recognized: false` for a startup warning (P52).
 */
export function resolveClaudeSurface(env: EnvReader = processEnv): {
  surface: ClaudeSurface;
  requested?: string;
  recognized: boolean;
} {
  const raw = env(CLAUDE_SURFACE_ENV_VAR)?.trim();
  if (!raw) return { surface: "anthropic", recognized: true };
  const lowered = raw.toLowerCase();
  if (lowered === "anthropic" || lowered === "messages" || lowered === "anthropic-messages") {
    return { surface: "anthropic", requested: raw, recognized: true };
  }
  if (lowered === "chat" || lowered === "completions" || lowered === "openai-completions") {
    return { surface: "chat", requested: raw, recognized: true };
  }
  return { surface: "anthropic", requested: raw, recognized: false };
}

export function openaiBaseUrl(rootUrl: string): string {
  return `${normalizeRootUrl(rootUrl)}/v1`;
}

export function claudeAnthropicBaseUrl(rootUrl: string): string {
  return `${normalizeRootUrl(rootUrl)}/claude`;
}

export function claudeChatBaseUrl(rootUrl: string): string {
  return `${normalizeRootUrl(rootUrl)}/claude/v1`;
}

export const ZERO_COST: ModelCost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/**
 * Compat flags for `/v1/chat/completions` (and `/claude/v1/chat/completions` fallback).
 *
 * - `maxTokensField: "max_tokens"` — documented in API2D's Apifox spec (including
 *   the Points pre-freeze behavior) and validated by the `40005` cap oracle.
 * - `supportsDeveloperRole: false` — sends `system`, accepted across OpenAI, Gemini,
 *   and Grok routes on the proxy.
 * - `supportsStore: false` / `supportsLongCacheRetention: false` / `supportsStrictMode: false` —
 *   keep OpenAI-only parameters off multi-vendor proxy traffic.
 */
export const CHAT_COMPAT: OpenAICompletionsCompat = {
  maxTokensField: "max_tokens",
  thinkingFormat: "openai",
  supportsDeveloperRole: false,
  supportsStore: false,
  supportsLongCacheRetention: false,
  supportsStrictMode: false,
  supportsUsageInStreaming: true,
  supportsFinishReason: true,
  requiresToolResultName: false,
  requiresAssistantAfterToolResult: false,
  requiresThinkingAsText: false,
  supportsOpenAIGrammarTools: false,
};

/**
 * Compat flags for `/claude/v1/messages`. Experimental Anthropic beta flags
 * (`supportsMessageThreads`, `supportsMidConvoEffort`, `supportsStrictTools`, etc.)
 * stay off so the API2D proxy does not choke on unfamiliar `anthropic-beta` headers.
 */
export const ANTHROPIC_COMPAT: AnthropicMessagesCompat = {
  supportsEagerToolInputStreaming: false,
  supportsLongCacheRetention: false,
  sendSessionAffinityHeaders: false,
  supportsStrictTools: false,
  supportsMidConvoEffort: false,
  supportsMidConvoSystemMessages: false,
  supportsMidConvoToolChanges: false,
  supportsMessageThreads: false,
};

export type Api2dModel = Model<GatewayApi>;

export function entryToModel(
  entry: CatalogEntry,
  rootUrl: string,
  claudeSurface: ClaudeSurface = "anthropic",
): Api2dModel {
  const cost = { ...ZERO_COST };

  if (entry.api === "anthropic-messages") {
    if (claudeSurface === "chat") {
      // Downgrade route: `/claude/v1/chat/completions`. Keep thinking parameters off
      // because the OpenAI-compat Claude wrapper does not standardize effort flags.
      const model: Model<"openai-completions"> = {
        id: entry.id,
        name: entry.name,
        api: "openai-completions",
        provider: PROVIDER_ID,
        baseUrl: claudeChatBaseUrl(rootUrl),
        reasoning: false,
        input: entry.input,
        cost,
        contextWindow: entry.contextWindow,
        maxTokens: entry.maxTokens,
        compat: { ...CHAT_COMPAT, supportsReasoningEffort: false },
      };
      return model;
    }

    const compat: AnthropicMessagesCompat = { ...ANTHROPIC_COMPAT };
    let reasoning = false;
    let thinkingLevelMap: Model<"anthropic-messages">["thinkingLevelMap"];

    if (entry.thinking.kind === "anthropic-budget") {
      reasoning = true;
    } else if (entry.thinking.kind === "anthropic-adaptive") {
      reasoning = true;
      compat.forceAdaptiveThinking = true;
      compat.supportsTemperature = entry.thinking.supportsTemperature;
      if (entry.thinking.levels) thinkingLevelMap = entry.thinking.levels;
    }

    const model: Model<"anthropic-messages"> = {
      id: entry.id,
      name: entry.name,
      api: "anthropic-messages",
      provider: PROVIDER_ID,
      baseUrl: claudeAnthropicBaseUrl(rootUrl),
      reasoning,
      input: entry.input,
      cost,
      contextWindow: entry.contextWindow,
      maxTokens: entry.maxTokens,
      compat,
    };
    if (thinkingLevelMap) model.thinkingLevelMap = thinkingLevelMap;
    return model;
  }

  // OpenAI-completions surface (OpenAI, Gemini, Grok)
  let reasoning = false;
  let supportsReasoningEffort = false;
  let thinkingLevelMap: Model<"openai-completions">["thinkingLevelMap"];

  if (entry.thinking.kind === "effort") {
    reasoning = true;
    supportsReasoningEffort = true;
    thinkingLevelMap = entry.thinking.levels;
  } else if (entry.thinking.kind === "always") {
    reasoning = true;
    supportsReasoningEffort = false;
    thinkingLevelMap = { off: null };
  }

  const model: Model<"openai-completions"> = {
    id: entry.id,
    name: entry.name,
    api: "openai-completions",
    provider: PROVIDER_ID,
    baseUrl: openaiBaseUrl(rootUrl),
    reasoning,
    input: entry.input,
    cost,
    contextWindow: entry.contextWindow,
    maxTokens: entry.maxTokens,
    compat: { ...CHAT_COMPAT, supportsReasoningEffort },
  };
  if (thinkingLevelMap) model.thinkingLevelMap = thinkingLevelMap;
  return model;
}

export function buildModels(
  rootUrl: string = resolveRootUrl(),
  claudeSurface: ClaudeSurface = resolveClaudeSurface().surface,
): Api2dModel[] {
  return CATALOG.map((entry) => entryToModel(entry, rootUrl, claudeSurface));
}

export const UNKNOWN_MODEL_DEFAULTS = {
  contextWindow: 32_768,
  maxTokens: 4_096,
} as const;

const VISION_FAMILY_RE = /^(gpt-(?:4o|4\.1|5|6)|claude-|gemini-|o1(?!-mini)|o3(?!-mini)|o4-mini)/i;

export function guessInput(id: string): ("text" | "image")[] {
  return VISION_FAMILY_RE.test(id) ? ["text", "image"] : ["text"];
}

/**
 * Build a conservative model entry for an unseen id returned by `GET /v1/models`.
 * Unmeasured ids receive `reasoning: false` and no `thinkingLevelMap` (pitfalls C28)
 * plus zero cost.
 */
export function unknownModelToModel(
  id: string,
  rootUrl: string,
  claudeSurface: ClaudeSurface = "anthropic",
  contextWindow: number = UNKNOWN_MODEL_DEFAULTS.contextWindow,
  maxTokens: number = UNKNOWN_MODEL_DEFAULTS.maxTokens,
): Api2dModel {
  const isClaude = id.toLowerCase().startsWith("claude-");
  const entry: CatalogEntry = {
    id,
    name: id,
    api: isClaude ? "anthropic-messages" : "openai-completions",
    contextWindow,
    maxTokens,
    input: guessInput(id),
    thinking: { kind: "none" },
    priceNote: `${POINTS_PRICE_NOTE}; discovered live`,
    provenance: "family-spec+cap",
  };
  return entryToModel(entry, rootUrl, claudeSurface);
}
