import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  CATALOG,
  EXCLUDED_RE,
  GATEWAY_MAX_OUTPUT_TOKENS,
  POINTS_PRICE_NOTE,
  SKIP_MODEL_IDS,
} from "../catalog.ts";
import { isKnownOrExcluded, parseListingIds } from "../discovery.ts";
import { ZERO_COST, buildModels } from "../models.ts";

test("catalog ids are unique and within gateway caps", () => {
  const seen = new Set<string>();
  for (const entry of CATALOG) {
    const lower = entry.id.toLowerCase();
    assert.equal(seen.has(lower), false, `duplicate catalog id: ${entry.id}`);
    seen.add(lower);
    assert.ok(entry.contextWindow > 0, `${entry.id}: contextWindow must be > 0`);
    assert.ok(entry.maxTokens > 0, `${entry.id}: maxTokens must be > 0`);
    assert.ok(
      entry.maxTokens <= GATEWAY_MAX_OUTPUT_TOKENS,
      `${entry.id}: maxTokens ${entry.maxTokens} exceeds measured gateway cap ${GATEWAY_MAX_OUTPUT_TOKENS}`,
    );
    assert.ok(
      entry.maxTokens <= entry.contextWindow,
      `${entry.id}: maxTokens ${entry.maxTokens} exceeds contextWindow ${entry.contextWindow}`,
    );
    assert.ok(entry.priceNote.includes("Points"), `${entry.id}: missing Points priceNote`);
  }
});

test("known = registered ∪ excluded covers 100% of live 2026-12-05 /v1/models fixture", () => {
  const raw = JSON.parse(
    readFileSync(new URL("./fixtures/models-listing.2026-12-05.json", import.meta.url), "utf8"),
  );
  const ids = parseListingIds(raw);
  assert.equal(ids.length, 140);

  const missing: string[] = [];
  for (const id of ids) {
    if (!isKnownOrExcluded(id)) missing.push(id);
  }
  assert.deepEqual(missing, [], `unaccounted /v1/models ids: ${missing.join(", ")}`);

  // Excluded/skipped ids must never appear in CATALOG
  for (const entry of CATALOG) {
    assert.equal(EXCLUDED_RE.test(entry.id), false, `${entry.id} matches EXCLUDED_RE`);
    assert.equal(SKIP_MODEL_IDS.has(entry.id), false, `${entry.id} is in SKIP_MODEL_IDS`);
  }
});

test("all built models publish zero USD cost (Points unit, C25) and consistent thinking maps", () => {
  const models = buildModels("https://oa.api2d.net", "anthropic");
  assert.equal(models.length, CATALOG.length);
  for (const m of models) {
    assert.deepEqual(m.cost, ZERO_COST, `${m.id}: must publish zero USD cost`);
    if (!m.reasoning) {
      assert.equal(m.thinkingLevelMap, undefined, `${m.id}: non-reasoning model must not carry thinkingLevelMap`);
    }
  }
  assert.ok(POINTS_PRICE_NOTE.includes("Points"));
});
