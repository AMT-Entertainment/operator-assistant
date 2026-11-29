import test from "node:test";
import assert from "node:assert/strict";
import {
  buildVoiceOptionsForLanguage,
  CURATED_VOICES,
  resolveVoiceSynthesisConfig,
} from "./voices";

test("CURATED_VOICES includes Polish Jacek, Zosia, and Gosia plus German and English voices", () => {
  const plNames = CURATED_VOICES.pl.map((v) => v.name);
  assert.ok(plNames.includes("Jacek"));
  assert.ok(plNames.includes("Zosia"));
  assert.ok(plNames.includes("Gosia"));
  assert.ok(plNames.length >= 6);
  assert.ok(CURATED_VOICES.de.length >= 5);
  assert.ok(CURATED_VOICES.en.length >= 5);
});

test("buildVoiceOptionsForLanguage merges OS voices without duplicating curated names", () => {
  const options = buildVoiceOptionsForLanguage("pl", "en", [
    { name: "Microsoft Paulina - Polish (Poland)", lang: "pl-PL", localService: true },
    { name: "Google US English", lang: "en-US", localService: false },
  ]);

  assert.equal(options[0].source, "system");
  assert.equal(options[0].name, "Microsoft Paulina - Polish (Poland)");

  // Paulina preset should be deduplicated against Microsoft Paulina system voice
  const paulinaPresets = options.filter((o) => o.name === "Paulina");
  assert.equal(paulinaPresets.length, 0);

  // Jacek & Zosia remain available as curated preset options
  assert.ok(options.some((o) => o.id === "Jacek" && o.source === "preset"));
  assert.ok(options.some((o) => o.id === "Zosia" && o.source === "preset"));
});

test("resolveVoiceSynthesisConfig matches OS voice by substring and preserves preset tuning", () => {
  const systemVoices = [
    { name: "Microsoft Zosia - Polish", lang: "pl-PL", localService: true },
    { name: "Microsoft Paulina - Polish", lang: "pl-PL", localService: true },
  ];

  const zosia = resolveVoiceSynthesisConfig("pl", "Zosia", systemVoices);
  assert.equal(zosia.systemVoice?.name, "Microsoft Zosia - Polish");
  assert.ok(zosia.pitch > 1.0);

  const jacek = resolveVoiceSynthesisConfig("pl", "Jacek", systemVoices);
  assert.equal(jacek.systemVoice?.name, "Microsoft Zosia - Polish");
  assert.ok(jacek.pitch < 0.95);
  assert.equal(jacek.locale, "pl-PL");
});
