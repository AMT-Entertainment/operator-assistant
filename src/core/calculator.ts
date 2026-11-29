import path from "node:path";
import fs from "node:fs";
import { create, all } from "mathjs";
import type { AnswerWarning, FormulaDefinition } from "./types.ts";

// Restricted safe mathjs instance (no arbitrary JS eval, no import/createUnit overrides)
const math = create(all, {});

export interface SandboxResult {
  resolvedPath: string;
  relativePath: string;
}

/**
 * Sandboxes any file path strictly inside `dataRoot`, rejecting path traversal,
 * null bytes, and symlink escapes outside the root.
 */
export function resolveSandboxedPath(dataRoot: string, requestedPath: string): SandboxResult {
  if (!requestedPath || typeof requestedPath !== "string") {
    throw new Error("Invalid file path.");
  }
  if (requestedPath.includes("\0")) {
    throw new Error("Path contains invalid null byte.");
  }
  const normalizedRoot = path.resolve(dataRoot);
  const cleanedReq = requestedPath.replace(/^[/\\]+/, "");
  const resolved = path.resolve(normalizedRoot, cleanedReq);

  if (
    resolved !== normalizedRoot &&
    !resolved.startsWith(normalizedRoot + path.sep)
  ) {
    throw new Error(`Access denied: path escapes data folder (${requestedPath}).`);
  }

  // Verify realpath if the file exists (guards against symlink traversal)
  if (fs.existsSync(resolved)) {
    const realRoot = fs.realpathSync(normalizedRoot);
    const realTarget = fs.realpathSync(resolved);
    if (
      realTarget !== realRoot &&
      !realTarget.startsWith(realRoot + path.sep)
    ) {
      throw new Error(`Access denied: symlink escapes data folder (${requestedPath}).`);
    }
  }

  const relativePath = path.relative(normalizedRoot, resolved).replace(/\\/g, "/");
  return { resolvedPath: resolved, relativePath };
}

export interface CalculateOutput {
  value: number;
  unit: string;
  formatted: string;
  expression: string;
}

export function evaluateExpression(
  expression: string,
  scope: Record<string, number> = {},
  decimals = 3
): CalculateOutput {
  const expr = expression.trim();
  if (!expr) {
    throw new Error("Expression cannot be empty.");
  }
  if (expr.length > 500) {
    throw new Error("Expression exceeds maximum allowed length.");
  }
  // Block assignment / function definition syntax or unsafe property access
  if (/[;{}]/.test(expr) || /\b(import|createUnit|evaluate|parse)\b/.test(expr)) {
    throw new Error("Unsupported syntax in expression.");
  }

  const evaluated = math.evaluate(expr, { ...scope });

  if (typeof evaluated === "number") {
    if (!Number.isFinite(evaluated)) {
      throw new Error("Calculation produced a non-finite number (check division by zero).");
    }
    const rounded = Number(evaluated.toFixed(decimals));
    return {
      value: rounded,
      unit: "",
      formatted: String(rounded),
      expression: expr,
    };
  }

  if (evaluated && typeof evaluated === "object" && "toNumber" in evaluated) {
    const unitObj = evaluated as {
      toNumber: (u?: string) => number;
      formatUnits: () => string;
      toString: () => string;
    };
    const unitStr = typeof unitObj.formatUnits === "function" ? unitObj.formatUnits() : "";
    const num = unitStr ? unitObj.toNumber(unitStr) : Number(evaluated);
    if (!Number.isFinite(num)) {
      throw new Error("Calculation produced a non-finite unit value.");
    }
    const rounded = Number(num.toFixed(decimals));
    return {
      value: rounded,
      unit: unitStr,
      formatted: unitStr ? `${rounded} ${unitStr}` : String(rounded),
      expression: expr,
    };
  }

  throw new Error("Expression did not evaluate to a numeric value.");
}

const CUSTOM_UNIT_ALIASES: Record<string, string> = {
  c: "degC",
  "°c": "degC",
  celsius: "degC",
  f: "degF",
  "°f": "degF",
  fahrenheit: "degF",
  k: "K",
  "m/min": "m / min",
  "ft/min": "ft / min",
  "kg/h": "kg / h",
  "lb/h": "lb / h",
  "g/cm3": "g / cm^3",
  "kg/m3": "kg / m^3",
  sec: "s",
  min: "min",
  pcs: "pcs",
};

function normalizeUnit(u: string): string {
  const key = u.trim().toLowerCase();
  return CUSTOM_UNIT_ALIASES[key] ?? u.trim();
}

export function convertUnitValue(
  value: number,
  fromUnit: string,
  toUnit: string,
  decimals = 4
): { value: number; from: string; to: string; formula: string } {
  if (!Number.isFinite(value)) {
    throw new Error("Input value must be a finite number.");
  }
  const fromNorm = normalizeUnit(fromUnit);
  const toNorm = normalizeUnit(toUnit);

  if (fromNorm === toNorm) {
    return {
      value: Number(value.toFixed(decimals)),
      from: fromUnit,
      to: toUnit,
      formula: `${value} ${fromUnit}`,
    };
  }

  const u = math.unit(value, fromNorm);
  const converted = u.toNumber(toNorm);
  if (!Number.isFinite(converted)) {
    throw new Error(`Cannot convert ${fromUnit} to ${toUnit}.`);
  }
  const rounded = Number(converted.toFixed(decimals));
  return {
    value: rounded,
    from: fromUnit,
    to: toUnit,
    formula: `convert(${value} ${fromUnit} -> ${toUnit})`,
  };
}

export interface RunFormulaOutput {
  formulaName: string;
  machine: string;
  value: number;
  unit: string;
  expression: string;
  inputs: Array<{ id: string; value: number; unit: string }>;
  sources: string[];
  warnings: AnswerWarning[];
}

export function executeFormula(
  formula: FormulaDefinition,
  rawInputs: Record<string, number | { value: number; unit?: string }>,
  decimals = 2
): RunFormulaOutput {
  const warnings: AnswerWarning[] = [];
  const scope: Record<string, number> = {};
  const normalizedInputs: Array<{ id: string; value: number; unit: string }> = [];

  for (const spec of formula.inputs) {
    const provided = rawInputs[spec.id];
    if (provided === undefined || provided === null) {
      throw new Error(`Missing required formula input '${spec.id}' (${spec.unit}).`);
    }

    let numVal: number;
    let providedUnit = spec.unit;

    if (typeof provided === "number") {
      numVal = provided;
    } else if (typeof provided === "object" && typeof provided.value === "number") {
      numVal = provided.value;
      if (provided.unit && provided.unit.trim() && provided.unit.trim() !== spec.unit) {
        // Attempt automatic unit conversion to the formula's required unit
        const conv = convertUnitValue(numVal, provided.unit, spec.unit, 6);
        warnings.push({
          level: "info",
          text: `Converted ${spec.id}: ${numVal} ${provided.unit} → ${conv.value} ${spec.unit}`,
        });
        numVal = conv.value;
        providedUnit = spec.unit;
      }
    } else {
      throw new Error(`Invalid input value for '${spec.id}'.`);
    }

    if (!Number.isFinite(numVal)) {
      throw new Error(`Input '${spec.id}' must be a finite number.`);
    }

    if (numVal < spec.min || numVal > spec.max) {
      warnings.push({
        level: "critical",
        text: `${spec.id} = ${numVal} ${spec.unit} is outside allowed limits [${spec.min} .. ${spec.max} ${spec.unit}].`,
      });
    }

    scope[spec.id] = numVal;
    normalizedInputs.push({
      id: spec.id,
      value: numVal,
      unit: providedUnit,
    });
  }

  const evalResult = evaluateExpression(formula.expression, scope, decimals);
  return {
    formulaName: formula.name,
    machine: formula.machine ?? "SHARED",
    value: evalResult.value,
    unit: formula.output_unit,
    expression: formula.expression,
    inputs: normalizedInputs,
    sources: formula.sourcePath ? [formula.sourcePath] : [],
    warnings,
  };
}
