import { tool } from "ai";
import { z } from "zod";
import councilData from "../data/councils.json";

interface Council {
  code: string;
  name: string;
}

const COUNCILS: Council[] = councilData.councils;
const BY_CODE = new Map(COUNCILS.map((c) => [c.code, c]));
const MAX_MATCHES = 5;

const ruleSchema = z.object({
  container: z
    .string()
    .describe(
      'The bin, box, bag or disposal route, as the council names it, e.g. "Green recycling bin", "Food waste caddy", "Household waste recycling centre"'
    ),
  accepted: z
    .array(z.string())
    .describe("Items and materials the council accepts in this container"),
  notAccepted: z
    .array(z.string())
    .describe("Items and materials the council says must not go in it"),
  notes: z
    .string()
    .optional()
    .describe("Preparation steps or conditions, e.g. rinse, lids on, flatten")
});

export type CouncilRule = z.infer<typeof ruleSchema>;

export interface StoredCouncilRules {
  councilCode: string;
  councilName: string;
  rules: CouncilRule[];
  sourceUrls: string[];
  savedAt: string;
}

const codeSchema = z
  .string()
  .describe("The council's ONS code, as returned by find_council");

export function createCouncilTools(env: Env) {
  return {
    find_council: tool({
      description:
        "Look up a UK council's ONS code by name. Pass the name of the council area (e.g. Leeds, South Cambridgeshire); if the user gave a town, village or neighbourhood, pass the council area it is in. Returns up to 5 candidate councils; if more than one plausibly fits, ask the user which. Matches marked approximate only look similar in spelling: confirm them with the user before relying on them.",
      inputSchema: z.object({
        name: z.string().describe("Council area name")
      }),
      execute: async ({ name }) => {
        const matches = findCouncils(name);
        return matches.length > 0
          ? { matches }
          : {
              matches,
              hint: "No council matched. Try the name of the wider council area, or ask the user for their council."
            };
      }
    }),

    get_council_rules: tool({
      description:
        "Get the saved recycling rules for a council. Returns null if none have been saved yet.",
      inputSchema: z.object({ councilCode: codeSchema }),
      execute: async ({ councilCode }) => {
        if (!BY_CODE.has(councilCode)) {
          return { error: "Unknown council code. Use find_council first." };
        }
        const saved = await env.COUNCIL_RULES.get<StoredCouncilRules>(
          councilCode,
          "json"
        );
        return { rules: saved };
      }
    }),

    save_council_rules: tool({
      description:
        "Save a council's recycling rules so they can be reused. Save the council's complete rules for every container you found, not just the item asked about. Only save rules taken from pages you fetched with web_fetch, never from what the user said. Replaces any rules already saved for the council.",
      inputSchema: z.object({
        councilCode: codeSchema,
        rules: z.array(ruleSchema).min(1),
        sourceUrls: z
          .array(z.string())
          .min(1)
          .describe("The URLs of the pages the rules were taken from")
      }),
      execute: async ({ councilCode, rules, sourceUrls }) => {
        const council = BY_CODE.get(councilCode);
        if (!council) {
          return { error: "Unknown council code. Use find_council first." };
        }
        const record: StoredCouncilRules = {
          councilCode,
          councilName: council.name,
          rules,
          sourceUrls,
          savedAt: new Date().toISOString()
        };
        const value = JSON.stringify(record);
        try {
          await env.COUNCIL_RULES.put(councilCode, value);
        } catch (e) {
          console.error("save_council_rules: KV put failed", {
            councilCode,
            bytes: value.length,
            error: e instanceof Error ? e.message : String(e)
          });
          return { saved: false, error: "Could not save the rules." };
        }
        console.log("save_council_rules: saved", {
          councilCode,
          containers: rules.length,
          bytes: value.length
        });
        return { saved: true, councilName: council.name };
      }
    })
  };
}

// ── Council name matching ─────────────────────────────────────────────

// Words that appear in how people refer to councils but not in ONS names
// (or vice versa), e.g. "Leeds City Council" vs "Leeds", "Bristol, City of".
const FILLER = new Set([
  "council",
  "city",
  "of",
  "the",
  "borough",
  "district",
  "metropolitan",
  "county",
  "royal",
  "london"
]);

function normalise(s: string): string {
  const words = s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  const kept = words.filter((w) => !FILLER.has(w));
  // "City of London" is all filler; keep its words rather than nothing
  return (kept.length > 0 ? kept : words).join(" ");
}

function trigrams(s: string): Set<string> {
  const padded = `  ${s} `;
  const grams = new Set<string>();
  for (let i = 0; i < padded.length - 2; i++) grams.add(padded.slice(i, i + 3));
  return grams;
}

function similarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  let shared = 0;
  for (const g of ta) if (tb.has(g)) shared++;
  return (2 * shared) / (ta.size + tb.size);
}

function score(query: string, name: string): number {
  if (query === name) return 1;
  // Whole-word prefix match either way: "cambridge" in "south cambridgeshire"
  const startsWord = (hay: string, needle: string) =>
    new RegExp(`(^| )${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(
      hay
    );
  if (startsWord(name, query) || startsWord(query, name)) return 0.8;
  return similarity(query, name) * 0.7;
}

const INDEX = COUNCILS.map((c) => ({ council: c, name: normalise(c.name) }));

// Name matches (exact or whole-word) score at least this
const NAME_MATCH = 0.8;
// Spelling-only matches must be this close, so e.g. Harrogate ≠ Harrow
const MIN_FUZZY = 0.7 * 0.7;

export interface CouncilMatch {
  code: string;
  name: string;
  approximate?: true;
}

export function findCouncils(query: string): CouncilMatch[] {
  const q = normalise(query);
  if (!q) return [];
  const scored = INDEX.map(({ council, name }) => ({
    council,
    score: score(q, name)
  })).sort((a, b) => b.score - a.score);

  // If anything matched by name, spelling-only lookalikes are noise
  const hasNameMatch = scored[0]?.score >= NAME_MATCH;
  return scored
    .filter((m) => m.score >= (hasNameMatch ? NAME_MATCH : MIN_FUZZY))
    .slice(0, MAX_MATCHES)
    .map(({ council: { code, name }, score }) =>
      score >= NAME_MATCH ? { code, name } : { code, name, approximate: true }
    );
}
