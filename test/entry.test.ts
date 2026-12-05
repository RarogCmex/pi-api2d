import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { PROVIDER_ID } from "../models.ts";

type Handler = (event: any, ctx?: any) => any;

function createFakePi() {
  let registered: any;
  const handlers = new Map<string, Handler[]>();
  const fakePi = {
    registerProvider(p: any) {
      registered = p;
    },
    registerCommand() {},
    registerTool() {},
    on(event: string, handler: Handler) {
      const list = handlers.get(event) ?? [];
      list.push(handler);
      handlers.set(event, list);
      return () => handlers.set(event, list.filter((h) => h !== handler));
    },
    emit(event: string, payload: any, ctx?: any) {
      let result: any;
      for (const handler of handlers.get(event) ?? []) {
        result = handler(payload, ctx) ?? result;
      }
      return result;
    },
  };
  return {
    fakePi,
    handlers,
    getRegistered: () => registered,
  };
}

/** pi's `_replaceMessageInPlace`: mutate target object, preserving identity. */
function replaceInPlace(target: Record<string, unknown>, replacement: Record<string, unknown>): void {
  for (const key of Object.keys(target)) delete target[key];
  Object.assign(target, replacement);
}

function errorStop(errorMessage: string, provider = PROVIDER_ID) {
  return {
    role: "assistant",
    content: [],
    api: "openai-completions",
    provider,
    model: "gpt-4o",
    usage: {
      input: 0,
      output: 0,
      cacheRead: 0,
      cacheWrite: 0,
      totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    },
    stopReason: "error",
    errorMessage,
    timestamp: 1,
  };
}

function runTurn(
  pi: ReturnType<typeof createFakePi>["fakePi"],
  rawErrorMessage: string,
  { hasUI = true, provider = PROVIDER_ID, entries = [] as unknown[] } = {},
) {
  const message = errorStop(rawErrorMessage, provider) as unknown as Record<string, unknown>;
  const endResult = pi.emit("message_end", { message });
  if (endResult?.message) replaceInPlace(message, endResult.message as Record<string, unknown>);
  const turnResult = pi.emit("turn_end", { outcome: "error", message, entries }, { hasUI });
  return { message, turnResult };
}

test("Layer 4: entry wiring, no before_provider_request hook, P51 in-place turn_end, print mode gate, and P52 warnings", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "pi api2d entry "));
  const prevHome = process.env.HOME;
  const prevAgentDir = process.env.PI_CODING_AGENT_DIR;
  const prevMirror = process.env.API2D_MIRROR;
  const prevClaude = process.env.API2D_CLAUDE_SURFACE;
  const prevBase = process.env.API2D_BASE_URL;
  const prevKey = process.env.API2D_API_KEY;

  try {
    process.env.HOME = tmp;
    process.env.PI_CODING_AGENT_DIR = join(tmp, "agent dir");
    delete process.env.API2D_BASE_URL;
    delete process.env.API2D_API_KEY;
    process.env.API2D_MIRROR = "bogus-mirror";
    process.env.API2D_CLAUDE_SURFACE = "bogus-surface";

    const mod = await import(`../index.ts?t=${Date.now()}`);
    const { fakePi, handlers, getRegistered } = createFakePi();
    await mod.default(fakePi as never);

    // Deliberate absence of before_provider_request hook
    assert.equal(handlers.has("before_provider_request"), false, "no payload hook should be registered");

    const provider = getRegistered();
    assert.ok(provider, "provider must be registered");
    assert.equal(provider.id, PROVIDER_ID);
    assert.ok(provider.getModels().length > 100);

    // P52: session_start emits warnings for unrecognized switches in UI mode
    const warnings: string[] = [];
    fakePi.emit(
      "session_start",
      {},
      {
        hasUI: true,
        ui: {
          notify(msg: string, level: string) {
            if (level === "warning") warnings.push(msg);
          },
        },
      },
    );
    assert.equal(warnings.length, 2);

    // P51: message_end rewrites in place, turn_end still classifies both auth and points
    const authTurn = runTurn(fakePi, `401: {"object":"error","message":"Unauthorized.1 bad forward key","code":40002}`);
    assert.ok((authTurn.message.errorMessage as string).includes("authentication failed"));
    assert.equal(authTurn.turnResult?.entries?.length, 1);
    assert.equal(authTurn.turnResult.entries[0].customType, "api2d-auth-help");

    // Dedupe on re-emit
    const dedupTurn = runTurn(fakePi, `401: bad key`, { entries: authTurn.turnResult.entries });
    assert.equal(dedupTurn.turnResult, undefined);

    const pointsTurn = runTurn(fakePi, `402: {"object":"error","message":"Not enough points","code":40201}`);
    assert.ok((pointsTurn.message.errorMessage as string).includes("insufficient Points"));
    assert.equal(pointsTurn.turnResult?.entries?.length, 1);
    assert.equal(pointsTurn.turnResult.entries[0].customType, "api2d-points-help");

    // Print mode (hasUI: false): turn_end must NOT append entries
    const printTurn = runTurn(fakePi, `402: Not enough points`, { hasUI: false });
    assert.equal(printTurn.turnResult, undefined);

    // Foreign provider message must not be touched
    const foreign = runTurn(fakePi, `401 bad key`, { provider: "openai" });
    assert.equal(foreign.message.errorMessage, "401 bad key");
    assert.equal(foreign.turnResult, undefined);
  } finally {
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    if (prevAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = prevAgentDir;
    if (prevMirror === undefined) delete process.env.API2D_MIRROR;
    else process.env.API2D_MIRROR = prevMirror;
    if (prevClaude === undefined) delete process.env.API2D_CLAUDE_SURFACE;
    else process.env.API2D_CLAUDE_SURFACE = prevClaude;
    if (prevBase === undefined) delete process.env.API2D_BASE_URL;
    else process.env.API2D_BASE_URL = prevBase;
    if (prevKey === undefined) delete process.env.API2D_API_KEY;
    else process.env.API2D_API_KEY = prevKey;
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("Layer 4: API2D_CLAUDE_SURFACE=chat registers Claude models on openai-completions", async () => {
  const prevClaude = process.env.API2D_CLAUDE_SURFACE;
  try {
    process.env.API2D_CLAUDE_SURFACE = "chat";
    const mod = await import(`../index.ts?chat=${Date.now()}`);
    const { fakePi, getRegistered } = createFakePi();
    await mod.default(fakePi as never);
    const provider = getRegistered();
    const claude = provider.getModels().find((m: any) => m.id === "claude-sonnet-4-6");
    assert.equal(claude.api, "openai-completions");
    assert.equal(claude.baseUrl, "https://oa.api2d.net/claude/v1");
  } finally {
    if (prevClaude === undefined) delete process.env.API2D_CLAUDE_SURFACE;
    else process.env.API2D_CLAUDE_SURFACE = prevClaude;
  }
});

test("Secret hygiene: no real Forward Key leaks in tracked/source files", () => {
  const realKeyPattern = /fk\d{4,}-[A-Za-z0-9]{12,}/;
  const root = new URL("..", import.meta.url).pathname;

  function walk(dir: string) {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      if (ent.name === "node_modules" || ent.name === ".git" || ent.name === "secret.env") continue;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (/\.(ts|js|mjs|json|md)$/i.test(ent.name)) {
        const text = readFileSync(full, "utf8");
        assert.equal(realKeyPattern.test(text), false, `secret leak detected in ${full}`);
      }
    }
  }
  walk(root);
});
