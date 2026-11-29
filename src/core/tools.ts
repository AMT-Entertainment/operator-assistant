import {
  convertUnitValue,
  evaluateExpression,
  executeFormula,
} from "./calculator.ts";
import { AppDatabase } from "./db.ts";
import { DataIndexer } from "./indexer.ts";
import type { AppSettings } from "./types.ts";

export const LLM_TOOL_DEFINITIONS = [
  {
    type: "function" as const,
    function: {
      name: "list_machines",
      description: "List all available machine folders detected in the operator data directory (e.g. TBA, TUB).",
      parameters: { type: "object", properties: {}, required: [] },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "search_data",
      description: "Full-text search across manuals, recipes, materials, specs, and formulas in the local data folder.",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "Keywords to search for (e.g. 'PVC sealing temperature', 'HDPE density')." },
          machine: { type: "string", description: "Optional machine ID filter such as 'TBA' or 'TUB'." },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "read_file",
      description: "Read a file inside the data folder (sandboxed). Supports optional line range.",
      parameters: {
        type: "object",
        properties: {
          path: { type: "string", description: "Relative path inside the data folder, e.g. 'machines/TBA/recipes/tba_production_recipes.csv'." },
          range: {
            type: "object",
            properties: {
              startLine: { type: "number" },
              endLine: { type: "number" },
            },
          },
        },
        required: ["path"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "get_machine_spec",
      description: "Retrieve specs.json constants, tolerances, and safety limits for a machine.",
      parameters: {
        type: "object",
        properties: {
          machine: { type: "string", description: "Machine name, e.g. 'TBA' or 'TUB'." },
        },
        required: ["machine"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "run_formula",
      description: "Execute a named formula from formulas.json with unit and min/max limit validation.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Exact formula name from formulas.json (e.g. 'tba_cycle_time')." },
          inputs: {
            type: "object",
            description: "Key-value map of input variable IDs to numbers or { value, unit } objects.",
          },
        },
        required: ["name", "inputs"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "calculate",
      description: "Deterministic mathjs calculator for arithmetic expressions and unit math. Never do math in your head.",
      parameters: {
        type: "object",
        properties: {
          expression: { type: "string", description: "Math expression, e.g. '(24000 / 8) * 1.5 / 60' or '25 mm + 1.2 cm'." },
        },
        required: ["expression"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "convert_units",
      description: "Convert a numeric value between engineering units (mm, in, bar, psi, C, F, m/min, ft/min, kg/h, lb/h).",
      parameters: {
        type: "object",
        properties: {
          value: { type: "number" },
          from: { type: "string" },
          to: { type: "string" },
        },
        required: ["value", "from", "to"],
      },
    },
  },
];

export class ToolExecutor {
  private readonly db: AppDatabase;
  private readonly indexer: DataIndexer;
  private readonly getSettings: () => AppSettings;

  constructor(
    db: AppDatabase,
    indexer: DataIndexer,
    getSettings: () => AppSettings
  ) {
    this.db = db;
    this.indexer = indexer;
    this.getSettings = getSettings;
  }

  execute(name: string, args: Record<string, unknown>): unknown {
    const settings = this.getSettings();
    const dataRoot = settings.data.dataFolderPath;
    const decimals = settings.calculation.decimals;

    switch (name) {
      case "list_machines": {
        return { machines: this.indexer.listMachines(dataRoot) };
      }

      case "search_data": {
        const query = String(args.query ?? "").trim();
        const machine = args.machine ? String(args.machine).toUpperCase() : undefined;
        if (!query) return { hits: [] };
        return { hits: this.db.searchChunks(query, machine, 6) };
      }

      case "read_file": {
        const relPath = String(args.path ?? "");
        const range = (args.range as { startLine?: number; endLine?: number } | undefined) ?? {};
        return this.indexer.readDataFile(dataRoot, relPath, range.startLine, range.endLine);
      }

      case "get_machine_spec": {
        const machine = String(args.machine ?? "");
        return this.indexer.getMachineSpec(dataRoot, machine);
      }

      case "run_formula": {
        const formulaName = String(args.name ?? "");
        const inputs = (args.inputs as Record<string, number | { value: number; unit?: string }>) ?? {};
        const formulas = this.indexer.listFormulas(
          dataRoot,
          settings.calculation.disabledFormulas
        );
        const target = formulas.find((f) => f.name === formulaName && f.enabled !== false);
        if (!target) {
          throw new Error(
            `Formula '${formulaName}' not found or disabled. Available: ${formulas
              .filter((f) => f.enabled !== false)
              .map((f) => f.name)
              .join(", ")}`
          );
        }
        return executeFormula(target, inputs, decimals);
      }

      case "calculate": {
        const expr = String(args.expression ?? "");
        return evaluateExpression(expr, {}, decimals);
      }

      case "convert_units": {
        const val = Number(args.value);
        const from = String(args.from ?? "");
        const to = String(args.to ?? "");
        return convertUnitValue(val, from, to, Math.max(decimals, 2));
      }

      default:
        throw new Error(`Unknown tool '${name}'.`);
    }
  }
}
