/**
 * Error normalization and user-facing clarification for API2D.
 *
 * API2D returns non-OpenAI JSON envelopes on HTTP errors:
 *   {"object":"error","message":"...","code":40002,"requestId":"..."}
 *
 * On pi 1.8.0, `openAICompletionsApi` preserves the full JSON body with the
 * HTTP status (`401: {"object":"error",...}`), and `anthropicMessagesApi`
 * preserves the status + `message` (`401 Unauthorized.1 bad forward key ...`).
 * `429` and `524` already match pi-ai's `isRetryableAssistantError`, while
 * `401`, `402`, `403`, and `400` are non-retryable.
 *
 * Rewrites below keep the original message intact (including status tokens,
 * vendor error codes `40001`-`40302`, and `requestId` where present) so pi's
 * classifiers stay invariant in both directions (pitfalls S33).
 */

import { API_KEY_ENV_VAR, API_KEYS_URL, PROVIDER_ID } from "./models.ts";

export const OVERFLOW_MARKER = "context_length_exceeded: ";
const AUTH_PREFIX = `${PROVIDER_ID}: authentication failed`;
const POINTS_PREFIX = `${PROVIDER_ID}: insufficient Points`;
const ROUTE_PREFIX = `${PROVIDER_ID}: endpoint or model denied`;

/**
 * Context-overflow patterns (never matches `Output token limit must not exceed 128000`
 * which is a `max_tokens` ceiling error, not prompt overflow).
 */
const OVERFLOW_RE =
  /context[_ ]length[_ ]exceeded|maximum context length|context window|prompt (?:is |tokens? )?too long|input (?:is |tokens? )?too long|too many tokens|exceeds? (?:the )?(?:model'?s )?(?:maximum )?(?:context|input)|输入.{0,12}超|超过.{0,12}(?:长度|上限)|超出.{0,12}(?:长度|上限)/i;

const RATE_LIMIT_VETO_RE =
  /rate.?limit|too many requests|\b429\b|"code"\s*:\s*"?42901"?|\bRPM\b|\bTPM\b|\bRPD\b|\bTPD\b|concurrency/i;

const AUTH_RE =
  /\b401\b|"code"\s*:\s*"?4000[1-4]"?|bad forward key|Unauthorized\.1/i;

const POINTS_RE =
  /\b402\b|"code"\s*:\s*"?40201"?|not enough points|点数不足/i;

const ROUTE_RE =
  /\b403\b|"code"\s*:\s*"?4030[12]"?|Only .* allowed now/i;

export function normalizeOverflowError(errorMessage: string): string | null {
  if (!errorMessage) return null;
  if (errorMessage.startsWith(OVERFLOW_MARKER)) return null;
  if (RATE_LIMIT_VETO_RE.test(errorMessage)) return null;
  if (!OVERFLOW_RE.test(errorMessage)) return null;
  return `${OVERFLOW_MARKER}${errorMessage}`;
}

export function clarifyAuthError(errorMessage: string): string | undefined {
  const trimmed = errorMessage.trim();
  if (!trimmed || trimmed.startsWith(AUTH_PREFIX)) return undefined;
  if (!AUTH_RE.test(trimmed)) return undefined;
  return (
    `${AUTH_PREFIX} (HTTP 401, codes 40001-40004). Check your Forward Key (fk...) at ` +
    `${API_KEYS_URL}, then run \`/login ${PROVIDER_ID}\` or update \`${API_KEY_ENV_VAR}\`. ` +
    `Original message: ${errorMessage}`
  );
}

export function clarifyPointsError(errorMessage: string): string | undefined {
  const trimmed = errorMessage.trim();
  if (!trimmed || trimmed.startsWith(POINTS_PREFIX)) return undefined;
  if (!POINTS_RE.test(trimmed)) return undefined;
  return (
    `${POINTS_PREFIX} (HTTP 402, code 40201). The Forward Key itself was accepted, ` +
    "so rotating keys will not help. Note: API2D pre-freezes Points based on `max_tokens` " +
    "(or the model max output when omitted), so low balances fail even on short prompts. " +
    `Top up Points at ${API_KEYS_URL} or lower \`max_tokens\`. ` +
    `Original message: ${errorMessage}`
  );
}

export function clarifyRouteError(errorMessage: string): string | undefined {
  const trimmed = errorMessage.trim();
  if (!trimmed || trimmed.startsWith(ROUTE_PREFIX)) return undefined;
  if (!ROUTE_RE.test(trimmed)) return undefined;
  return (
    `${ROUTE_PREFIX} (HTTP 403, codes 40301/40302). The requested model or endpoint path ` +
    "is not permitted on that route (for example, Claude models belong on `/claude/v1/messages`, " +
    "and `/v1/responses` is not enabled on API2D). " +
    `Original message: ${errorMessage}`
  );
}

export interface AssistantErrorLike {
  role: string;
  stopReason?: string;
  provider?: string;
  errorMessage?: string;
}

function isProviderErrorMessage(msg: AssistantErrorLike): boolean {
  return (
    msg.role === "assistant" &&
    msg.stopReason === "error" &&
    msg.provider === PROVIDER_ID &&
    typeof msg.errorMessage === "string"
  );
}

export function shouldClarifyAuth(msg: AssistantErrorLike): boolean {
  return isProviderErrorMessage(msg) && AUTH_RE.test(msg.errorMessage!.trim());
}

export function shouldClarifyPoints(msg: AssistantErrorLike): boolean {
  return isProviderErrorMessage(msg) && POINTS_RE.test(msg.errorMessage!.trim());
}
