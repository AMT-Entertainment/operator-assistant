import test from "node:test";
import assert from "node:assert/strict";
import { GREETINGS_BY_LANG, getChatGreeting, pickNextGreetingIndex } from "./greetings";

test("GREETINGS_BY_LANG provides 50 unique non-empty greetings in EN, DE, and PL", () => {
  for (const lang of ["en", "de", "pl"] as const) {
    const items = GREETINGS_BY_LANG[lang];
    assert.equal(items.length, 50, `Expected 50 greetings for ${lang}`);
    const unique = new Set(items.map((s) => s.trim()));
    assert.equal(unique.size, 50, `Expected 50 unique greetings for ${lang}`);
    assert.ok(items.every((s) => s.trim().length >= 10));
  }
});

test("pickNextGreetingIndex always picks a different greeting index", () => {
  for (let prev = 0; prev < 50; prev++) {
    const nextMin = pickNextGreetingIndex(prev, 50, () => 0);
    const nextMax = pickNextGreetingIndex(prev, 50, () => 0.9999);
    assert.notEqual(nextMin, prev);
    assert.notEqual(nextMax, prev);
    assert.ok(nextMin >= 0 && nextMin < 50);
    assert.ok(nextMax >= 0 && nextMax < 50);
  }
  assert.equal(getChatGreeting("en", 0), GREETINGS_BY_LANG.en[0]);
  assert.equal(getChatGreeting("pl", 50), GREETINGS_BY_LANG.pl[0]);
});
