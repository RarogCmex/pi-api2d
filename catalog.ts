/**
 * Curated API2D.com model catalog.
 *
 * Data provenance:
 *   - Live endpoint discovery: `GET https://oa.api2d.net/v1/models`
 *     (2026-12-05, raw fixture in `test/fixtures/models-listing.2026-12-05.json`)
 *     returned 140 ids.
 *   - Live surface allowlists captured from pre-inference `403 code 40302`
 *     rejections on impossible model ids (2026-12-05):
 *       - `POST /v1/chat/completions` → 100 allowed ids (97 chat + 3 embeddings)
 *       - `POST /claude/v1/messages`  → 37 allowed ids (Claude models)
 *       - `POST /v1/responses`        → 403 `40301` ("Only /v1/chat/completions && /v1/embeddings allowed now")
 *   - Gateway output cap oracle (`max_tokens: 99999999` on `/v1/chat/completions`
 *     → 400 `40005` "Output token limit must not exceed 128000"; `max_tokens: -1`
 *     on `/claude/v1/messages` → 400 `40011` "max_tokens must be a positive
 *     integer no greater than 128000", probed 2026-12-05 across 24 representative
 *     models, 0P spent). Gateway ceiling = 128_000 on both surfaces; model
 *     `maxTokens` values below come from pi-ai's built-in catalog / upstream
 *     specs, clamped to <= 128_000.
 *   - Context windows and thinking capabilities come from pi-ai 1.8.0's
 *     built-in provider catalogs (`openai`, `anthropic`, `google`, `xai`) and
 *     upstream family specs (marked `est` / `upstream spec` — gateway per-model
 *     context limits were not probed with oversized prompts to avoid billing).
 *   - Pricing: API2D bills in Points (`P`, ~1.5x official provider rates;
 *     minimum 1P per call, cached identical bodies free for 24h). Because no
 *     fixed USD/P exchange rate is published (P cost varies by top-up tier),
 *     USD `ModelCost` is published as zeros + `priceNote` (pitfalls C25).
 *
 * Deliberately NOT registered (`EXCLUDED_RE` / `SKIP_MODEL_IDS`):
 *   - Non-chat modalities in `/v1/models` / allowlist (14 ids):
 *     `dall-e-2`, `dall-e-3` (image generation), `whisper-1` (ASR),
 *     `tts-1`, `tts-1-1106`, `tts-1-hd`, `tts-1-hd-1106` (TTS),
 *     `text-embedding-ada-002`, `text-embedding-3-small`,
 *     `text-embedding-3-large` (embeddings), `davinci-002`, `babbage-002`,
 *     `gpt-3.5-turbo-instruct`, `gpt-3.5-turbo-instruct-0914` (legacy
 *     completions only — absent from `/v1/chat/completions` allowlist).
 *   - Legacy Claude without modern tool-calling support (3 ids):
 *     `claude-2.0`, `claude-2.1`, `claude-instant-1.2`.
 */

import type { ThinkingLevelMap } from "@earendil-works/pi-ai";

export type GatewayApi = "openai-completions" | "anthropic-messages";

export type ThinkingControl =
  | { kind: "none" }
  | { kind: "always" }
  | { kind: "effort"; levels: ThinkingLevelMap }
  | { kind: "anthropic-budget" }
  | { kind: "anthropic-adaptive"; levels?: ThinkingLevelMap; supportsTemperature: boolean };

export interface CatalogEntry {
  id: string;
  name: string;
  api: GatewayApi;
  /** Context window (from pi-ai built-in catalog / upstream family spec; not oversized-probed). */
  contextWindow: number;
  /** Output token cap (<= 128_000 gateway ceiling measured 2026-12-05). */
  maxTokens: number;
  input: ("text" | "image")[];
  thinking: ThinkingControl;
  /** Native platform billing unit note ("Points (P)"). */
  priceNote: string;
  /** Provenance tag for docs/tests. */
  provenance: "pi-builtin+cap" | "family-spec+cap";
}

export const GATEWAY_MAX_OUTPUT_TOKENS = 128_000;

export const POINTS_PRICE_NOTE =
  "API2D bills in Points (P, ~1.5x upstream rates; 1P min/req; exact USD/P depends on top-up tier)";

export const EXCLUDED_RE =
  /^(dall-e-|whisper-|tts-|text-embedding-|davinci-|babbage-|gpt-image-|gpt-transcribe|gpt-realtime|.*-instruct)/i;

export const SKIP_MODEL_IDS = new Set<string>([
  "claude-2.0",
  "claude-2.1",
  "claude-instant-1.2",
]);

/** o1, o3, o4-mini, Gemini 2.5/3 Pro: low/medium/high only (no off/minimal/xhigh). */
export const EFFORT_LMH_NO_OFF: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: null,
  max: null,
};

/** GPT-5 / GPT-5-mini / GPT-5-nano: minimal..high, no off. */
export const EFFORT_GPT5_NO_OFF: ThinkingLevelMap = {
  off: null,
  minimal: "minimal",
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: null,
  max: null,
};

/** GPT-5-pro: high only. */
export const EFFORT_HIGH_ONLY: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: null,
  medium: null,
  high: "high",
  xhigh: null,
  max: null,
};

/** GPT-5.1: off="none", low..high. */
export const EFFORT_GPT51: ThinkingLevelMap = {
  off: "none",
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: null,
  max: null,
};

/** GPT-5.2 / 5.4 / 5.4-mini / 5.4-nano / 5.5: off="none", low..xhigh. */
export const EFFORT_GPT52_55: ThinkingLevelMap = {
  off: "none",
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: null,
};

/** GPT-5.4-pro: medium..xhigh, no off. */
export const EFFORT_GPT54_PRO: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: null,
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: null,
};

/** GPT-5.6* / GPT-6-sol / GPT-6-luna / GPT-6.1-terra: off="none", low..max. */
export const EFFORT_GPT56_6: ThinkingLevelMap = {
  off: "none",
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

/** GPT-6-astra / GPT-6.1-sol / GPT-6.2-astra / GPT-6.2-sol: always thinking, low..max. */
export const EFFORT_GPT6_ALWAYS: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

/** Grok-3-mini*: xAI supports low/high only. */
export const EFFORT_GROK_MINI: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: "low",
  high: "high",
  xhigh: null,
  max: null,
};

/** Claude 4.6 (sonnet/opus): adaptive thinking with optional max, off allowed. */
export const CLAUDE_46_LEVELS: ThinkingLevelMap = {
  max: "max",
};

/** Claude 4.7 / 4.8 / 5: adaptive thinking with xhigh/max, off allowed. */
export const CLAUDE_47_5_LEVELS: ThinkingLevelMap = {
  xhigh: "xhigh",
  max: "max",
};

/** Claude 5.5 / Fable 5*: forced adaptive thinking (off=null), no minimal. */
export const CLAUDE_55_FORCED_LEVELS: ThinkingLevelMap = {
  off: null,
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

/** Claude Haiku 5.5: adaptive thinking, low..max, off allowed. */
export const CLAUDE_55_HAIKU_LEVELS: ThinkingLevelMap = {
  minimal: null,
  low: "low",
  medium: "medium",
  high: "high",
  xhigh: "xhigh",
  max: "max",
};

function openaiChat(
  id: string,
  name: string,
  contextWindow: number,
  maxTokens: number,
  input: ("text" | "image")[],
  thinking: ThinkingControl,
  provenance: CatalogEntry["provenance"] = "pi-builtin+cap",
): CatalogEntry {
  return {
    id,
    name,
    api: "openai-completions",
    contextWindow,
    maxTokens: Math.min(maxTokens, GATEWAY_MAX_OUTPUT_TOKENS),
    input,
    thinking,
    priceNote: POINTS_PRICE_NOTE,
    provenance,
  };
}

function claudeEntry(
  id: string,
  name: string,
  contextWindow: number,
  maxTokens: number,
  thinking: ThinkingControl,
  provenance: CatalogEntry["provenance"] = "pi-builtin+cap",
): CatalogEntry {
  return {
    id,
    name,
    api: "anthropic-messages",
    contextWindow,
    maxTokens: Math.min(maxTokens, GATEWAY_MAX_OUTPUT_TOKENS),
    input: ["text", "image"],
    thinking,
    priceNote: POINTS_PRICE_NOTE,
    provenance,
  };
}

const TEXT: ("text" | "image")[] = ["text"];
const VISION: ("text" | "image")[] = ["text", "image"];
const NONE: ThinkingControl = { kind: "none" };
const ALWAYS: ThinkingControl = { kind: "always" };
const ANTHROPIC_BUDGET: ThinkingControl = { kind: "anthropic-budget" };

export const CATALOG: readonly CatalogEntry[] = [
  // === OpenAI GPT-6.x / 5.x (allowlist + /v1/models 2026-12-05) ===
  openaiChat("gpt-6.2-astra", "GPT-6.2 Astra", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT6_ALWAYS }),
  openaiChat("gpt-6.2-sol", "GPT-6.2 Sol", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT6_ALWAYS }),
  openaiChat("gpt-6.1-sol", "GPT-6.1 Sol", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT6_ALWAYS }),
  openaiChat("gpt-6.1-terra", "GPT-6.1 Terra", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }),
  openaiChat("gpt-6-astra", "GPT-6 Astra", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT6_ALWAYS }),
  openaiChat("gpt-6-sol", "GPT-6 Sol", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }),
  openaiChat("gpt-6-luna", "GPT-6 Luna", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }),

  openaiChat("gpt-5.6", "GPT-5.6", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }, "family-spec+cap"),
  openaiChat("gpt-5.6-sol", "GPT-5.6 Sol", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }),
  openaiChat("gpt-5.6-terra", "GPT-5.6 Terra", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }),
  openaiChat("gpt-5.6-luna", "GPT-5.6 Luna", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT56_6 }),

  openaiChat("gpt-5.5", "GPT-5.5", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }),
  openaiChat("gpt-5.5-2026-04-23", "GPT-5.5 (2026-04-23)", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }, "family-spec+cap"),

  openaiChat("gpt-5.4", "GPT-5.4", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }),
  openaiChat("gpt-5.4-2026-03-05", "GPT-5.4 (2026-03-05)", 272_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }, "family-spec+cap"),
  openaiChat("gpt-5.4-pro", "GPT-5.4 Pro", 1_050_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT54_PRO }),
  openaiChat("gpt-5.4-pro-2026-03-05", "GPT-5.4 Pro (2026-03-05)", 1_050_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT54_PRO }, "family-spec+cap"),
  openaiChat("gpt-5.4-mini", "GPT-5.4 Mini", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }),
  openaiChat("gpt-5.4-mini-2026-03-17", "GPT-5.4 Mini (2026-03-17)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }, "family-spec+cap"),
  openaiChat("gpt-5.4-nano", "GPT-5.4 Nano", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }),
  openaiChat("gpt-5.4-nano-2026-03-17", "GPT-5.4 Nano (2026-03-17)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }, "family-spec+cap"),

  openaiChat("gpt-5.2", "GPT-5.2", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }),
  openaiChat("gpt-5.2-2025-12-11", "GPT-5.2 (2025-12-11)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT52_55 }, "family-spec+cap"),
  openaiChat("gpt-5.2-chat-latest", "GPT-5.2 Chat Latest", 128_000, 16_384, VISION, NONE, "family-spec+cap"),

  openaiChat("gpt-5.1", "GPT-5.1", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT51 }),
  openaiChat("gpt-5.1-2025-11-13", "GPT-5.1 (2025-11-13)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT51 }, "family-spec+cap"),

  openaiChat("gpt-5", "GPT-5", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT5_NO_OFF }),
  openaiChat("gpt-5-2025-08-07", "GPT-5 (2025-08-07)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT5_NO_OFF }, "family-spec+cap"),
  openaiChat("gpt-5-mini", "GPT-5 Mini", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT5_NO_OFF }),
  openaiChat("gpt-5-mini-2025-08-07", "GPT-5 Mini (2025-08-07)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT5_NO_OFF }, "family-spec+cap"),
  openaiChat("gpt-5-nano", "GPT-5 Nano", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT5_NO_OFF }),
  openaiChat("gpt-5-nano-2025-08-07", "GPT-5 Nano (2025-08-07)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_GPT5_NO_OFF }, "family-spec+cap"),
  openaiChat("gpt-5-pro", "GPT-5 Pro", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_HIGH_ONLY }),
  openaiChat("gpt-5-pro-2025-10-06", "GPT-5 Pro (2025-10-06)", 400_000, 128_000, VISION, { kind: "effort", levels: EFFORT_HIGH_ONLY }, "family-spec+cap"),

  // === OpenAI o-series ===
  openaiChat("o4-mini", "o4-mini", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o4-mini-2025-04-16", "o4-mini (2025-04-16)", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o3", "o3", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }),
  openaiChat("o3-2025-04-16", "o3 (2025-04-16)", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o3-pro", "o3 Pro", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }),
  openaiChat("o3-pro-2025-06-10", "o3 Pro (2025-06-10)", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o3-mini", "o3-mini", 200_000, 100_000, TEXT, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o3-mini-2025-01-31", "o3-mini (2025-01-31)", 200_000, 100_000, TEXT, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o1", "o1", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o1-2024-12-17", "o1 (2024-12-17)", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("o1-pro", "o1 Pro", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_HIGH_ONLY }, "family-spec+cap"),
  openaiChat("o1-pro-2025-03-19", "o1 Pro (2025-03-19)", 200_000, 100_000, VISION, { kind: "effort", levels: EFFORT_HIGH_ONLY }, "family-spec+cap"),
  openaiChat("o1-mini", "o1-mini", 128_000, 65_536, TEXT, ALWAYS, "family-spec+cap"),
  openaiChat("o1-mini-2024-09-12", "o1-mini (2024-09-12)", 128_000, 65_536, TEXT, ALWAYS, "family-spec+cap"),

  // === OpenAI GPT-4.1 / 4o / 4 / 3.5 ===
  openaiChat("gpt-4.1", "GPT-4.1", 1_047_576, 32_768, VISION, NONE),
  openaiChat("gpt-4.1-2025-04-14", "GPT-4.1 (2025-04-14)", 1_047_576, 32_768, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4.1-mini", "GPT-4.1 Mini", 1_047_576, 32_768, VISION, NONE),
  openaiChat("gpt-4.1-mini-2025-04-14", "GPT-4.1 Mini (2025-04-14)", 1_047_576, 32_768, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4.1-nano", "GPT-4.1 Nano", 1_047_576, 32_768, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4.1-nano-2025-04-14", "GPT-4.1 Nano (2025-04-14)", 1_047_576, 32_768, VISION, NONE, "family-spec+cap"),

  openaiChat("gpt-4o", "GPT-4o", 128_000, 16_384, VISION, NONE),
  openaiChat("gpt-4o-2024-11-20", "GPT-4o (2024-11-20)", 128_000, 16_384, VISION, NONE),
  openaiChat("gpt-4o-2024-08-06", "GPT-4o (2024-08-06)", 128_000, 16_384, VISION, NONE),
  openaiChat("gpt-4o-2024-05-13", "GPT-4o (2024-05-13)", 128_000, 4_096, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4o-mini", "GPT-4o Mini", 128_000, 16_384, VISION, NONE),
  openaiChat("gpt-4o-mini-2024-07-18", "GPT-4o Mini (2024-07-18)", 128_000, 16_384, VISION, NONE, "family-spec+cap"),

  openaiChat("gpt-4-turbo", "GPT-4 Turbo", 128_000, 4_096, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4-turbo-2024-04-09", "GPT-4 Turbo (2024-04-09)", 128_000, 4_096, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4-turbo-preview", "GPT-4 Turbo Preview", 128_000, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-4-0125-preview", "GPT-4 (0125 Preview)", 128_000, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-4-1106-preview", "GPT-4 (1106 Preview)", 128_000, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-4-vision-preview", "GPT-4 Vision Preview", 128_000, 4_096, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4-1106-vision-preview", "GPT-4 (1106 Vision Preview)", 128_000, 4_096, VISION, NONE, "family-spec+cap"),
  openaiChat("gpt-4", "GPT-4", 8_192, 8_192, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-4-0613", "GPT-4 (0613)", 8_192, 8_192, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-4-0314", "GPT-4 (0314)", 8_192, 8_192, TEXT, NONE, "family-spec+cap"),

  openaiChat("gpt-3.5-turbo", "GPT-3.5 Turbo", 16_385, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-3.5-turbo-0125", "GPT-3.5 Turbo (0125)", 16_385, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-3.5-turbo-1106", "GPT-3.5 Turbo (1106)", 16_385, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-3.5-turbo-16k", "GPT-3.5 Turbo 16K", 16_385, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-3.5-turbo-16k-0613", "GPT-3.5 Turbo 16K (0613)", 16_385, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-3.5-turbo-0613", "GPT-3.5 Turbo (0613)", 4_096, 4_096, TEXT, NONE, "family-spec+cap"),
  openaiChat("gpt-3.5-turbo-0301", "GPT-3.5 Turbo (0301)", 4_096, 4_096, TEXT, NONE, "family-spec+cap"),

  // === Google Gemini (via /v1/chat/completions) ===
  openaiChat("gemini-3.1-pro-preview", "Gemini 3.1 Pro Preview", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }),
  openaiChat("gemini-3-pro-preview", "Gemini 3 Pro Preview", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("gemini-2.5-pro", "Gemini 2.5 Pro", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }),
  openaiChat("gemini-2.5-pro-preview-06-05", "Gemini 2.5 Pro (06-05)", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("gemini-2.5-pro-preview-05-06", "Gemini 2.5 Pro (05-06)", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("gemini-2.5-pro-preview-03-25", "Gemini 2.5 Pro (03-25)", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("gemini-2.5-pro-exp-03-25", "Gemini 2.5 Pro Exp (03-25)", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }, "family-spec+cap"),
  openaiChat("gemini-2.5-flash", "Gemini 2.5 Flash", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }),
  openaiChat("gemini-2.5-flash-lite", "Gemini 2.5 Flash Lite", 1_048_576, 65_536, VISION, { kind: "effort", levels: EFFORT_LMH_NO_OFF }),
  openaiChat("gemini-2.0-flash", "Gemini 2.0 Flash", 1_048_576, 8_192, VISION, NONE, "family-spec+cap"),
  openaiChat("gemini-2.0-flash-lite", "Gemini 2.0 Flash Lite", 1_048_576, 8_192, VISION, NONE, "family-spec+cap"),
  openaiChat("gemini-2.0-flash-lite-preview-02-05", "Gemini 2.0 Flash Lite (02-05)", 1_048_576, 8_192, VISION, NONE, "family-spec+cap"),

  // === xAI Grok (via /v1/chat/completions) ===
  openaiChat("grok-3", "Grok 3", 131_072, 128_000, TEXT, NONE, "family-spec+cap"),
  openaiChat("grok-3-latest", "Grok 3 Latest", 131_072, 128_000, TEXT, NONE, "family-spec+cap"),
  openaiChat("grok-3-fast", "Grok 3 Fast", 131_072, 128_000, TEXT, NONE, "family-spec+cap"),
  openaiChat("grok-3-fast-latest", "Grok 3 Fast Latest", 131_072, 128_000, TEXT, NONE, "family-spec+cap"),
  openaiChat("grok-3-mini", "Grok 3 Mini", 131_072, 128_000, TEXT, { kind: "effort", levels: EFFORT_GROK_MINI }, "family-spec+cap"),
  openaiChat("grok-3-mini-latest", "Grok 3 Mini Latest", 131_072, 128_000, TEXT, { kind: "effort", levels: EFFORT_GROK_MINI }, "family-spec+cap"),
  openaiChat("grok-3-mini-fast", "Grok 3 Mini Fast", 131_072, 128_000, TEXT, { kind: "effort", levels: EFFORT_GROK_MINI }, "family-spec+cap"),
  openaiChat("grok-3-mini-fast-latest", "Grok 3 Mini Fast Latest", 131_072, 128_000, TEXT, { kind: "effort", levels: EFFORT_GROK_MINI }, "family-spec+cap"),

  // === Anthropic Claude (via /claude/v1/messages) ===
  claudeEntry("claude-opus-5-5", "Claude Opus 5.5", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_55_FORCED_LEVELS,
    supportsTemperature: false,
  }),
  claudeEntry("claude-sonnet-5-5", "Claude Sonnet 5.5", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_55_FORCED_LEVELS,
    supportsTemperature: false,
  }),
  claudeEntry("claude-haiku-5-5", "Claude Haiku 5.5", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_55_HAIKU_LEVELS,
    supportsTemperature: false,
  }),
  claudeEntry("claude-opus-5", "Claude Opus 5", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_47_5_LEVELS,
    supportsTemperature: false,
  }),
  claudeEntry("claude-fable-5-2", "Claude Fable 5.2", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_55_FORCED_LEVELS,
    supportsTemperature: true,
  }),
  claudeEntry("claude-fable-5", "Claude Fable 5", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_55_FORCED_LEVELS,
    supportsTemperature: true,
  }),
  claudeEntry("claude-opus-4-8", "Claude Opus 4.8", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_47_5_LEVELS,
    supportsTemperature: false,
  }),
  claudeEntry("claude-opus-4-7", "Claude Opus 4.7", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_47_5_LEVELS,
    supportsTemperature: false,
  }),
  claudeEntry("claude-opus-4-6", "Claude Opus 4.6", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_46_LEVELS,
    supportsTemperature: true,
  }),
  claudeEntry("claude-sonnet-4-6", "Claude Sonnet 4.6", 1_000_000, 128_000, {
    kind: "anthropic-adaptive",
    levels: CLAUDE_46_LEVELS,
    supportsTemperature: true,
  }),

  claudeEntry("claude-opus-4-5", "Claude Opus 4.5", 200_000, 64_000, ANTHROPIC_BUDGET),
  claudeEntry("claude-opus-4-5-20251101", "Claude Opus 4.5 (2025-11-01)", 200_000, 64_000, ANTHROPIC_BUDGET),
  claudeEntry("claude-haiku-4-5", "Claude Haiku 4.5", 200_000, 64_000, ANTHROPIC_BUDGET),
  claudeEntry("claude-haiku-4-5-20251001", "Claude Haiku 4.5 (2025-10-01)", 200_000, 64_000, ANTHROPIC_BUDGET),
  claudeEntry("claude-sonnet-4-5", "Claude Sonnet 4.5", 200_000, 64_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-sonnet-4-5-20250929", "Claude Sonnet 4.5 (2025-09-29)", 200_000, 64_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-opus-4-1", "Claude Opus 4.1", 200_000, 32_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-opus-4-1-20250805", "Claude Opus 4.1 (2025-08-05)", 200_000, 32_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-opus-4-0", "Claude Opus 4", 200_000, 32_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-opus-4-20250514", "Claude Opus 4 (2025-05-14)", 200_000, 32_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-sonnet-4-0", "Claude Sonnet 4", 200_000, 64_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-sonnet-4-20250514", "Claude Sonnet 4 (2025-05-14)", 200_000, 64_000, ANTHROPIC_BUDGET, "family-spec+cap"),

  claudeEntry("claude-3-7-sonnet-latest", "Claude 3.7 Sonnet Latest", 200_000, 64_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-3-7-sonnet-20250219", "Claude 3.7 Sonnet (2025-02-19)", 200_000, 64_000, ANTHROPIC_BUDGET, "family-spec+cap"),
  claudeEntry("claude-3-5-sonnet-latest", "Claude 3.5 Sonnet Latest", 200_000, 8_192, NONE, "family-spec+cap"),
  claudeEntry("claude-3-5-sonnet-20241022", "Claude 3.5 Sonnet (2024-10-22)", 200_000, 8_192, NONE, "family-spec+cap"),
  claudeEntry("claude-3-5-sonnet-20240620", "Claude 3.5 Sonnet (2024-06-20)", 200_000, 8_192, NONE, "family-spec+cap"),
  claudeEntry("claude-3-5-haiku-latest", "Claude 3.5 Haiku Latest", 200_000, 8_192, NONE, "family-spec+cap"),
  claudeEntry("claude-3-5-haiku-20241022", "Claude 3.5 Haiku (2024-10-22)", 200_000, 8_192, NONE, "family-spec+cap"),
  claudeEntry("claude-3-opus-latest", "Claude 3 Opus Latest", 200_000, 4_096, NONE, "family-spec+cap"),
  claudeEntry("claude-3-opus-20240229", "Claude 3 Opus (2024-02-29)", 200_000, 4_096, NONE, "family-spec+cap"),
  claudeEntry("claude-3-sonnet-20240229", "Claude 3 Sonnet (2024-02-29)", 200_000, 4_096, NONE, "family-spec+cap"),
  claudeEntry("claude-3-haiku-latest", "Claude 3 Haiku Latest", 200_000, 4_096, NONE, "family-spec+cap"),
  claudeEntry("claude-3-haiku-20240307", "Claude 3 Haiku (2024-03-07)", 200_000, 4_096, NONE, "family-spec+cap"),
];
