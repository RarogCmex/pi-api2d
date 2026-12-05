/**
 * Provider assembly for API2D.com.
 *
 * Node-loadable (imports only core `@earendil-works/pi-ai`, never compat-only
 * adapter factories — `index.ts` injects those).
 */

import {
  createProvider,
  envApiKeyAuth,
  type ApiKeyAuth,
  type Provider,
  type ProviderStreams,
} from "@earendil-works/pi-ai";
import { fetchApi2dModels } from "./discovery.ts";
import {
  API_KEY_ENV_VAR,
  API_KEYS_URL,
  BASE_URL_ENV_VAR,
  CLAUDE_SURFACE_ENV_VAR,
  MIRROR_ENV_VAR,
  buildModels,
  normalizeRootUrl,
  openaiBaseUrl,
  resolveClaudeSurface,
  resolveRootUrl,
  type ClaudeSurface,
  type GatewayApi,
} from "./models.ts";

export { API_KEYS_URL, BASE_URL_ENV_VAR, CLAUDE_SURFACE_ENV_VAR, MIRROR_ENV_VAR };
export const API_KEY_AUTH_NAME = "API2D Forward Key";

export interface Api2dApis {
  "openai-completions": ProviderStreams;
  "anthropic-messages"?: ProviderStreams;
}

export type KeyValidationVerdict =
  | { ok: true; availablePoints?: number; expireAt?: number }
  | { ok: false; status: number; body: string }
  | { ok: "unverifiable"; reason: string };

/**
 * Zero-inference key validation via `GET {root}/dashboard/billing/credit_grants`.
 *
 * Measured 2026-12-05:
 *   - valid Forward Key → HTTP 200 `{ object: "credit_summary", total_available: P, expire_at }`
 *   - invalid key       → HTTP 401 `{ object: "error", code: 40002, ... }`
 * (By contrast, `GET /v1/models` returns 200 even with an invalid key, so it is
 * NOT an auth oracle.)
 */
export async function validateKeyZeroInference(
  key: string,
  rootUrl: string,
  fetchImpl: typeof fetch = globalThis.fetch,
  timeoutMs = 8_000,
): Promise<KeyValidationVerdict> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const url = `${normalizeRootUrl(rootUrl)}/dashboard/billing/credit_grants`;
    const response = await fetchImpl(url, {
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      signal: controller.signal,
    });
    const text = await response.text().catch(() => "");
    if (response.ok) {
      try {
        const parsed = JSON.parse(text) as { total_available?: unknown; expire_at?: unknown };
        const availablePoints =
          typeof parsed.total_available === "number" && Number.isFinite(parsed.total_available)
            ? parsed.total_available
            : undefined;
        const expireAt =
          typeof parsed.expire_at === "number" && Number.isFinite(parsed.expire_at)
            ? parsed.expire_at
            : undefined;
        return { ok: true, availablePoints, expireAt };
      } catch {
        return { ok: true };
      }
    }
    if (response.status === 401 || response.status === 403) {
      return { ok: false, status: response.status, body: text };
    }
    return { ok: "unverifiable", reason: `HTTP ${response.status}` };
  } catch (error) {
    return {
      ok: "unverifiable",
      reason: error instanceof Error ? error.message : String(error),
    };
  } finally {
    clearTimeout(timer);
  }
}

export function api2dApiKeyAuth(
  rootUrl: string = resolveRootUrl(),
  fetchImpl: typeof fetch = globalThis.fetch,
): ApiKeyAuth {
  const base = envApiKeyAuth(API_KEY_AUTH_NAME, [API_KEY_ENV_VAR]);
  return {
    ...base,

    async login(interaction) {
      interaction.signal.throwIfAborted();
      interaction.notify({
        type: "info",
        message: "Create or copy an API2D Forward Key (fk...) from your console:",
        links: [{ url: API_KEYS_URL, label: "API2D console" }],
      });
      const entered = await interaction.prompt({
        type: "secret",
        message: API_KEY_AUTH_NAME,
        placeholder: "fk...",
      });
      interaction.signal.throwIfAborted();
      const key = entered.trim();
      if (!key) throw new Error("No API key entered.");
      if (!key.startsWith("fk")) {
        interaction.notify({
          type: "info",
          message:
            "That does not start with `fk` (API2D Forward Key prefix). Saving anyway if accepted.",
        });
      }
      const verdict = await validateKeyZeroInference(key, rootUrl, fetchImpl);
      if (verdict.ok === false) {
        throw new Error(
          `API2D rejected the key (HTTP ${verdict.status} on /dashboard/billing/credit_grants). ` +
            `Verify your Forward Key at ${API_KEYS_URL}.`,
        );
      }
      if (verdict.ok === "unverifiable") {
        interaction.notify({
          type: "info",
          message: `Could not reach API2D to validate key (${verdict.reason}); saving anyway.`,
        });
      } else if (verdict.availablePoints !== undefined) {
        interaction.notify({
          type: "info",
          message: `API2D key verified — available balance: ${verdict.availablePoints} P.`,
        });
      }
      return { type: "api_key", key };
    },

    async resolve(input) {
      const trimmedCred =
        input.credential?.type === "api_key" ? input.credential.key?.trim() : undefined;
      const sanitizedInput = trimmedCred
        ? { ...input, credential: { ...input.credential!, key: trimmedCred } }
        : { ...input, credential: undefined };
      const resolved = await base.resolve(sanitizedInput);
      const key = resolved?.auth.apiKey?.trim();
      if (!resolved || !key) return undefined;
      return { ...resolved, auth: { ...resolved.auth, apiKey: key } };
    },
  };
}

export function buildApi2dProvider(
  apis: Api2dApis,
  rootUrl: string = resolveRootUrl(),
  claudeSurface: ClaudeSurface = resolveClaudeSurface().surface,
): Provider<GatewayApi> {
  const apiMap: Partial<Record<GatewayApi, ProviderStreams>> = {
    "openai-completions": apis["openai-completions"],
  };
  if (claudeSurface === "anthropic" && apis["anthropic-messages"]) {
    apiMap["anthropic-messages"] = apis["anthropic-messages"];
  }

  return createProvider<GatewayApi>({
    id: "api2d",
    name: "API2D",
    baseUrl: openaiBaseUrl(rootUrl),
    auth: { apiKey: api2dApiKeyAuth(rootUrl) },
    models: buildModels(rootUrl, claudeSurface),
    fetchModels: (context) => fetchApi2dModels(rootUrl, claudeSurface, context),
    api: apiMap,
  });
}
