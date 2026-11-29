import type {
  AppLanguage,
  AppSettings,
  StructuredAssistantResponse,
  ToolTraceItem,
} from "./types.ts";
import { ToolExecutor } from "./tools.ts";

interface LocalQueryInput {
  userMessage: string;
  machine: string;
  settings: AppSettings;
  reason: "offline" | "no_key";
}

function localizedNotice(lang: AppLanguage, reason: "offline" | "no_key"): string {
  if (reason === "offline") {
    if (lang === "de") {
      return "Offline-Modus aktiv: Antwort aus dem lokalen Mexpol-Datenindex und mathjs-Rechner erstellt.";
    }
    if (lang === "pl") {
      return "Tryb offline aktywny: odpowiedź przygotowana z lokalnego indeksu Mexpol i kalkulatora mathjs.";
    }
    return "Offline mode active: answered from the local Mexpol data index and mathjs calculator.";
  }

  if (lang === "de") {
    return "Kein NVIDIA NIM API-Schlüssel in Secrets oder .env hinterlegt — Antwort aus dem lokalen Mexpol-Datenindex erstellt.";
  }
  if (lang === "pl") {
    return "Brak klucza NVIDIA NIM w Secrets lub .env — odpowiedź z lokalnego indeksu danych Mexpol.";
  }
  return "NVIDIA NIM API key not set in Secrets or .env — answered from local Mexpol data index and mathjs.";
}

function normalizeUnitAlias(raw: string): string {
  const clean = raw.trim().replace(/^°/, "");
  const lower = clean.toLowerCase();
  if (lower === "c" || lower === "celsius") return "C";
  if (lower === "f" || lower === "fahrenheit") return "F";
  if (lower === "inches" || lower === "inch") return "in";
  if (lower === "bars") return "bar";
  return clean;
}

/**
 * Deterministic shop-floor query handler when running offline or before a NIM API key is added.
 * Supports direct unit conversions, `calc:` / `=` expressions, and local FTS5 manual/spec lookups.
 */
export function runLocalAssistantQuery(
  executor: ToolExecutor,
  input: LocalQueryInput
): { response: StructuredAssistantResponse; toolTraces: ToolTraceItem[] } {
  const lang = input.settings.general.language;
  const text = input.userMessage.trim();
  const toolTraces: ToolTraceItem[] = [];
  const notice = localizedNotice(lang, input.reason);

  // 1. Direct unit conversion pattern: "25 mm to in", "180 °C in F", "4.8 bar -> psi"
  const convMatch = text.match(
    /^(-?\d+(?:[.,]\d+)?)\s*([°a-zA-Z/]+)\s*(?:to|in|->|na|auf|zu)\s*([°a-zA-Z/]+)\s*\??$/i
  );
  if (convMatch) {
    const val = Number(convMatch[1].replace(",", "."));
    const from = normalizeUnitAlias(convMatch[2]);
    const to = normalizeUnitAlias(convMatch[3]);
    try {
      const out = executor.execute("convert_units", { value: val, from, to }) as {
        value: number;
        from: string;
        to: string;
        formula: string;
      };
      toolTraces.push({
        name: "convert_units",
        args: { value: val, from, to },
        status: "done",
        summary: "OK",
      });
      return {
        toolTraces,
        response: {
          lang,
          display: `**${out.value} ${out.to}** (\`${out.formula}\`)`,
          spoken: `${out.value} ${out.to}.`,
          result: {
            value: out.value,
            unit: out.to,
            formula: out.formula,
            machine: input.machine === "ALL" ? "SHARED" : input.machine,
            inputs: [{ id: "input", value: val, unit: out.from }],
            sources: ["shared/conversions.json"],
          },
          warnings: [{ level: "info", text: notice }],
          needs_input: [],
        },
      };
    } catch {
      // Fall through to search
    }
  }

  // 2. Direct arithmetic expression: "calc: 60 / 40", "= (24000 / 8) * 1.5", or pure numeric expression
  const calcPrefixMatch = text.match(/^(?:calc:|rechnen:|oblicz:|=)\s*(.+)$/i);
  const pureMathMatch = /^[0-9+\-*/().\s,]+$/.test(text) && /[+\-*/]/.test(text);
  const exprCandidate = calcPrefixMatch?.[1]?.trim() || (pureMathMatch ? text : "");
  if (exprCandidate) {
    const normalizedExpr = exprCandidate.replace(/,/g, ".");
    try {
      const out = executor.execute("calculate", { expression: normalizedExpr }) as {
        value: number;
        unit: string;
        expression: string;
      };
      toolTraces.push({
        name: "calculate",
        args: { expression: normalizedExpr },
        status: "done",
        summary: "OK",
      });
      return {
        toolTraces,
        response: {
          lang,
          display: `**${out.value}${out.unit ? ` ${out.unit}` : ""}** (\`${out.expression}\`)`,
          spoken: `${out.value}${out.unit ? ` ${out.unit}` : ""}.`,
          result: {
            value: out.value,
            unit: out.unit,
            formula: out.expression,
            machine: input.machine === "ALL" ? "SHARED" : input.machine,
            inputs: [],
            sources: [],
          },
          warnings: [{ level: "info", text: notice }],
          needs_input: [],
        },
      };
    } catch {
      // Fall through to search
    }
  }

  // 3. FTS5 search across Mexpol manuals, specs, formulas, recipes, materials
  const machineFilter =
    input.machine && input.machine !== "ALL" ? input.machine : undefined;
  const searchResult = executor.execute("search_data", {
    query: text,
    machine: machineFilter,
  }) as {
    hits: Array<{ relativePath: string; machine: string; content: string }>;
  };

  toolTraces.push({
    name: "search_data",
    args: { query: text, machine: machineFilter ?? "ALL" },
    status: "done",
    summary: `${searchResult.hits.length} hits`,
  });

  if (searchResult.hits.length > 0) {
    const topHits = searchResult.hits.slice(0, 3);
    const sources = Array.from(new Set(topHits.map((h) => h.relativePath)));
    const lines = topHits.map((h) => {
      const firstLine = h.content
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0 && !l.startsWith("#")) ?? h.content.slice(0, 140);
      return `**${h.machine}** (\`${h.relativePath}\`): ${firstLine.slice(0, 180)}`;
    });

    const spokenFirst =
      lang === "de"
        ? `Gefunden in ${sources[0]}.`
        : lang === "pl"
          ? `Znaleziono w ${sources[0]}.`
          : `Found matching data in ${sources[0]}.`;

    return {
      toolTraces,
      response: {
        lang,
        display: lines.join("\n"),
        spoken: spokenFirst,
        result: null,
        warnings: [{ level: "info", text: notice }],
        needs_input: [],
      },
    };
  }

  const noHitDisplay =
    lang === "de"
      ? "Keine direkten Treffer im lokalen Mexpol-Index gefunden. Nutzen Sie die Schnellberechnungen oder den Datenbrowser."
      : lang === "pl"
        ? "Brak bezpośrednich dopasowań w lokalnym indeksie Mexpol. Skorzystaj z szybkich obliczeń lub przeglądarki danych."
        : "No direct match found in the local Mexpol data index. Try the quick calculation tiles or Data Browser.";

  return {
    toolTraces,
    response: {
      lang,
      display: noHitDisplay,
      spoken: "",
      result: null,
      warnings: [{ level: "info", text: notice }],
      needs_input: [],
    },
  };
}
