/**
 * Additive, unknowns-only live discovery over `GET {root}/v1/models`.
 *
 * Guarantees:
 *   - Never throws (offline, missing key, non-200, malformed JSON → `[]`).
 *   - Additive and unknowns-only: never re-emits any curated catalog id OR
 *     deliberately excluded id (`known = registered ∪ excluded`, pitfalls C28).
 *   - Bounded timeout (~8s) chained to `context.signal` with listener cleanup.
 */

import type { Api2dModel, ClaudeSurface } from "./models.ts";
import {
  API_KEY_ENV_VAR,
  openaiBaseUrl,
  unknownModelToModel,
} from "./models.ts";
import { CATALOG, EXCLUDED_RE, SKIP_MODEL_IDS } from "./catalog.ts";

const DISCOVERY_TIMEOUT_MS = 8_000;

export const KNOWN_IDS: ReadonlySet<string> = new Set([
  ...CATALOG.map((e) => e.id.toLowerCase()),
  ...[...SKIP_MODEL_IDS].map((id) => id.toLowerCase()),
]);

export function isKnownOrExcluded(id: string): boolean {
  const lowered = id.toLowerCase();
  if (KNOWN_IDS.has(lowered)) return true;
  if (EXCLUDED_RE.test(id)) return true;
  return false;
}

export interface DiscoveryContext {
  credential?: { type?: string; key?: string };
  signal?: AbortSignal;
}

type EnvReader = (name: string) => string | undefined;
const processEnv: EnvReader = (name) =>
  typeof process !== "undefined" ? process.env?.[name] : undefined;

export function resolveDiscoveryKey(
  context?: DiscoveryContext,
  env: EnvReader = processEnv,
): string | undefined {
  const fromCred =
    context?.credential?.type === "api_key" ? context.credential.key?.trim() : undefined;
  if (fromCred) return fromCred;
  const fromEnv = env(API_KEY_ENV_VAR)?.trim();
  return fromEnv ? fromEnv : undefined;
}

export function parseListingIds(payload: unknown): string[] {
  if (!payload || typeof payload !== "object") return [];
  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const ids: string[] = [];
  for (const item of data) {
    const id =
      item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string"
        ? (item as { id: string }).id.trim()
        : "";
    if (id) ids.push(id);
  }
  return ids;
}

export async function fetchApi2dModels(
  rootUrl: string,
  claudeSurface: ClaudeSurface = "anthropic",
  context?: DiscoveryContext,
  fetchImpl: typeof fetch = globalThis.fetch,
  env: EnvReader = processEnv,
): Promise<Api2dModel[]> {
  if (context?.signal?.aborted) return [];
  const key = resolveDiscoveryKey(context, env);
  if (!key) return [];

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), DISCOVERY_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  context?.signal?.addEventListener("abort", onAbort, { once: true });

  try {
    const url = `${openaiBaseUrl(rootUrl)}/models`;
    const response = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${key}` },
      signal: controller.signal,
    });
    if (!response.ok) return [];
    const json = await response.json();
    const ids = parseListingIds(json);
    const seen = new Set<string>();
    const out: Api2dModel[] = [];
    for (const id of ids) {
      const lowered = id.toLowerCase();
      if (seen.has(lowered)) continue;
      seen.add(lowered);
      if (isKnownOrExcluded(id)) continue;
      out.push(unknownModelToModel(id, rootUrl, claudeSurface));
    }
    return out;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
    context?.signal?.removeEventListener("abort", onAbort);
  }
}
