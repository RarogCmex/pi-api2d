/**
 * Offline-suite guard and loader alias.
 *
 * Preloaded via `node --test --import ./test/no-network.ts 'test/*.test.ts'`:
 *   1. Replaces `globalThis.fetch` with a throwing stub so any accidental network
 *      call fails in milliseconds instead of hitting API2D or hanging on DNS.
 *   2. Aliases bare `@earendil-works/pi-ai` to `@earendil-works/pi-ai/compat`,
 *      matching pi's extension loader so `index.ts` can be imported directly.
 */

import { registerHooks } from "node:module";

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@earendil-works/pi-ai") {
      return next("@earendil-works/pi-ai/compat", context);
    }
    return next(specifier, context);
  },
});

globalThis.fetch = (async (input: unknown) => {
  const url = typeof input === "string" ? input : ((input as { url?: string })?.url ?? String(input));
  throw new Error(
    `offline suite dialed out: ${url} — stub fetch in the test or move the check to live/check.ts`,
  );
}) as unknown as typeof fetch;

// Ambient-switch isolation. The provider must honour API2D_BASE_URL,
// API2D_MIRROR and API2D_CLAUDE_SURFACE at runtime — that is its
// override/mirror/surface contract — so the resolvers keep reading process.env
// by default. The consequence is that a developer who exports one of them
// cannot run the suite: the assertions on the default endpoint and surface then
// fail for a correct plugin. Cleared before any source module is imported.
// Keep in sync with the *_ENV_VAR/switch constants in the source; spelled out
// because a preload must not import the tree it is isolating. Tests that need a
// switch pass it explicitly.
for (const name of ["API2D_BASE_URL", "API2D_MIRROR", "API2D_CLAUDE_SURFACE"]) {
  delete process.env[name];
}
