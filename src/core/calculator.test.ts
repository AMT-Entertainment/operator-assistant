import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import {
  convertUnitValue,
  evaluateExpression,
  executeFormula,
  resolveSandboxedPath,
} from "./calculator";
import type { FormulaDefinition } from "./types";

test("evaluateExpression computes deterministic arithmetic and rejects unsafe code", () => {
  const res = evaluateExpression("60 / strokes_per_min", { strokes_per_min: 40 }, 2);
  assert.equal(res.value, 1.5);

  const unitRes = evaluateExpression("25.4 mm to in", {}, 3);
  assert.equal(unitRes.value, 1);
  assert.equal(unitRes.unit, "in");

  assert.throws(() => evaluateExpression("1 / 0"), /non-finite/i);
  assert.throws(() => evaluateExpression("import('fs')"), /Unsupported syntax/i);
});

test("convertUnitValue converts industrial units accurately", () => {
  const barToPsi = convertUnitValue(5, "bar", "psi", 2);
  assert.ok(Math.abs(barToPsi.value - 72.52) < 0.05);

  const cToF = convertUnitValue(150, "C", "F", 1);
  assert.equal(cToF.value, 302);

  const mMinToFtMin = convertUnitValue(18, "m/min", "ft/min", 2);
  assert.ok(Math.abs(mMinToFtMin.value - 59.06) < 0.1);
});

test("executeFormula validates bounds, converts compatible units, and warns on out-of-range", () => {
  const formula: FormulaDefinition = {
    name: "tba_cycle_time",
    machine: "TBA",
    sourcePath: "machines/TBA/formulas.json",
    description: { en: "Cycle time", de: "Taktzeit", pl: "Czas cyklu" },
    inputs: [
      { id: "strokes_per_min", unit: "1/min", min: 10, max: 65 },
      { id: "cavities", unit: "pcs", min: 1, max: 24 },
    ],
    expression: "60 / strokes_per_min",
    output_unit: "s",
  };

  const ok = executeFormula(formula, { strokes_per_min: 40, cavities: 8 }, 2);
  assert.equal(ok.value, 1.5);
  assert.equal(ok.warnings.length, 0);

  const outOfRange = executeFormula(formula, { strokes_per_min: 80, cavities: 8 }, 2);
  assert.equal(outOfRange.value, 0.75);
  assert.equal(outOfRange.warnings[0]?.level, "critical");

  assert.throws(
    () => executeFormula(formula, { strokes_per_min: 40 }, 2),
    /Missing required formula input/
  );
});

test("executeFormula auto-converts compatible input units before running formula", () => {
  const formula: FormulaDefinition = {
    name: "tub_cut_cycle_time",
    machine: "TUB",
    description: { en: "Cut cycle", de: "Schnitt", pl: "Cięcie" },
    inputs: [
      { id: "cut_length_mm", unit: "mm", min: 100, max: 6000 },
      { id: "puller_speed_m_min", unit: "m/min", min: 2, max: 45 },
    ],
    expression: "(cut_length_mm / 1000) / (puller_speed_m_min / 60)",
    output_unit: "s",
  };

  const res = executeFormula(
    formula,
    {
      cut_length_mm: { value: 1.2, unit: "m" },
      puller_speed_m_min: 18,
    },
    2
  );
  assert.equal(res.value, 4);
  assert.equal(res.warnings[0]?.level, "info");
});

test("resolveSandboxedPath blocks directory traversal and null bytes", () => {
  const root = path.resolve(process.cwd(), "data-sample");
  const ok = resolveSandboxedPath(root, "machines/TBA/specs.json");
  assert.equal(ok.relativePath, "machines/TBA/specs.json");

  assert.throws(() => resolveSandboxedPath(root, "../../etc/passwd"), /escapes data folder/);
  assert.throws(() => resolveSandboxedPath(root, "machines/TBA/../../../package.json"), /escapes data folder/);
  assert.throws(() => resolveSandboxedPath(root, "bad\0path.txt"), /null byte/);
});
