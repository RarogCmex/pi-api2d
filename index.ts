/**
 * API2D.com provider extension for pi.
 *
 * Registers `api2d` via `createProvider`:
 *   - OpenAI / Gemini / Grok on `{root}/v1/chat/completions` (`openai-completions`)
 *   - Claude on `{root}/claude/v1/messages` (`anthropic-messages`, default) or
 *     `{root}/claude/v1/chat/completions` when `API2D_CLAUDE_SURFACE=chat`
 *   - Zero-inference `/login` validation via `/dashboard/billing/credit_grants`
 *   - Additive, unknowns-only discovery overlay via `GET /v1/models`
 *   - Readable overflow / Points (402) / route (403) / auth (401) errors
 *
 * Deliberately registers NO `before_provider_request` hook: compat flags and
 * per-model `baseUrl`/`api` pins cover the wire shapes without payload mutation
 * (asserted in `test/entry.test.ts`).
 */

// NOTE: pi's extension loader aliases bare "@earendil-works/pi-ai" to pi-ai's
// compat entrypoint, which re-exports `openAICompletionsApi` and
// `anthropicMessagesApi`. All other modules import core symbols only so they
// run directly under `node --test`.
import { anthropicMessagesApi, openAICompletionsApi } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import {
  clarifyAuthError,
  clarifyPointsError,
  clarifyRouteError,
  normalizeOverflowError,
  shouldClarifyAuth,
  shouldClarifyPoints,
} from "./errors.ts";
import {
  API_KEY_ENV_VAR,
  API_KEYS_URL,
  CLAUDE_SURFACE_ENV_VAR,
  MIRROR_ENV_VAR,
  PROVIDER_ID,
  resolveClaudeSurface,
  resolveRootEndpoint,
} from "./models.ts";
import { buildApi2dProvider } from "./provider.ts";

export default function (pi: ExtensionAPI) {
  const endpoint = resolveRootEndpoint();
  const claude = resolveClaudeSurface();

  // P52: warn in UI sessions when an env switch carries an unrecognized value
  // and therefore fell back to the default.
  pi.on("session_start", (_event, ctx) => {
    if (!ctx.hasUI) return;
    if (!endpoint.recognized && endpoint.requestedMirror) {
      ctx.ui.notify(
        `api2d: unrecognized ${MIRROR_ENV_VAR}="${endpoint.requestedMirror}" (expected oa|openai); using ${endpoint.rootUrl}.`,
        "warning",
      );
    }
    if (!claude.recognized && claude.requested) {
      ctx.ui.notify(
        `api2d: unrecognized ${CLAUDE_SURFACE_ENV_VAR}="${claude.requested}" (expected anthropic|chat); using ${claude.surface}.`,
        "warning",
      );
    }
  });

  // Transient error normalization (order: overflow → 402 points → 403 route → 401 auth).
  pi.on("message_end", (event) => {
    const message = event.message;
    if (message.role !== "assistant") return;
    if (message.stopReason !== "error") return;
    if (message.provider !== PROVIDER_ID) return;

    const raw = message.errorMessage ?? "";
    const overflow = normalizeOverflowError(raw);
    if (overflow) return { message: { ...message, errorMessage: overflow } };

    if (shouldClarifyPoints(message)) {
      const points = clarifyPointsError(raw);
      if (points) return { message: { ...message, errorMessage: points } };
    }

    const route = clarifyRouteError(raw);
    if (route) return { message: { ...message, errorMessage: route } };

    if (!shouldClarifyAuth(message)) return;
    const auth = clarifyAuthError(raw);
    if (auth) return { message: { ...message, errorMessage: auth } };
  });

  // Persistent TUI helper entry on 401/402, gated on ctx.hasUI so `pi -p`
  // continues printing the assistant error message rather than blank output.
  pi.on("turn_end", (event, ctx) => {
    if (!ctx.hasUI) return;
    if (event.outcome !== "error") return;
    const msg = event.message as unknown as {
      role: string;
      stopReason?: string;
      provider?: string;
      errorMessage?: string;
    };
    const points = shouldClarifyPoints(msg);
    const auth = !points && shouldClarifyAuth(msg);
    if (!points && !auth) return;

    const customType = points ? "api2d-points-help" : "api2d-auth-help";
    if (event.entries.some((e) => (e as { customType?: string }).customType === customType)) {
      return;
    }

    const content = points
      ? `API2D: insufficient Points (HTTP 402, code 40201). The Forward Key was accepted, ` +
        `so rotating keys will not help. Top up Points at ${API_KEYS_URL} or set a smaller ` +
        `\`max_tokens\` (API2D pre-freezes Points up to max output when omitted).`
      : `API2D: authentication failed (HTTP 401, codes 40001-40004). Check your Forward Key ` +
        `(fk...) at ${API_KEYS_URL}, then run \`/login ${PROVIDER_ID}\` or update \`${API_KEY_ENV_VAR}\`.`;

    return {
      entries: [
        ...event.entries,
        {
          type: "custom_message",
          customType,
          content,
          display: true,
        },
      ],
    };
  });

  pi.registerProvider(
    buildApi2dProvider(
      {
        "openai-completions": openAICompletionsApi(),
        "anthropic-messages": anthropicMessagesApi(),
      },
      endpoint.rootUrl,
      claude.surface,
    ),
  );
}
