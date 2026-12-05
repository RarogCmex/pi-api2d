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
