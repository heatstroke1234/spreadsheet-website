// Builds the `baseline` variant ("today's Auto routing") from the per-model passes
// without new API calls: for each case, classifyModel() picks a model, and that model's
// rows (same rep indices, same calls) are copied in along with their traces.
//
//   npx tsx eval/chat-routing/make-auto-baseline.ts [flowDir]
//
// v1/v2/v3 must be the Haiku/Sonnet/Opus passes. Re-run after any of them changes.

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { classifyModel, type ChatModelId } from "@/app/api/chat/models";
import { CASES } from "./cases";

const flow = process.argv[2] ?? ".claude/hillclimb/chat-routing";
const VARIANT_FOR: Record<ChatModelId, string> = {
  "claude-haiku-5-5": "v1",
  "claude-sonnet-5-5": "v2",
  "claude-opus-5-5": "v3",
};

type Row = { prompt_id: string; rep: number; model: string };
const rowsOf = (variant: string): Row[] =>
  readFileSync(join(flow, variant, "results.jsonl"), "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));

const byVariant = Object.fromEntries(Object.values(VARIANT_FOR).map((v) => [v, rowsOf(v)]));
const out = join(flow, "baseline");
mkdirSync(join(out, "traces"), { recursive: true });

const lines: string[] = [];
for (const c of CASES) {
  const model = classifyModel(c.question);
  const variant = VARIANT_FOR[model];
  const rows = byVariant[variant].filter((r) => r.prompt_id === c.id);
  if (rows.length === 0) throw new Error(`no ${variant} rows for ${c.id}`);
  for (const r of rows) {
    if (r.model !== model) throw new Error(`${variant}/${c.id} was served by ${r.model}, expected ${model}`);
    lines.push(JSON.stringify(r));
    const trace = `${r.prompt_id}_rep${r.rep}.json`;
    if (existsSync(join(flow, variant, "traces", trace)))
      copyFileSync(join(flow, variant, "traces", trace), join(out, "traces", trace));
  }
}
writeFileSync(join(out, "results.jsonl"), lines.join("\n") + "\n");
writeFileSync(
  join(out, "change.md"),
  "Auto routing: Haiku 5.5 default, Sonnet 5.5 escalation (classifyModel)\n\nNot a separate run: each case's rows are copied from the pass for the model classifyModel() picks (v1 Haiku 5.5, v2 Sonnet 5.5, v3 Opus 5.5), same calls and reps.\n"
);
console.log(`baseline: ${lines.length} rows from ${CASES.length} cases`);
