// Re-grades saved answers after a grader change, with no API calls: rebuilds each row's
// output and tool list from its trace and rewrites `grade`/`explanation` in place.
//
//   npx tsx eval/chat-routing/regrade.ts [flowDir] [variant...]
//
// Then re-run make-auto-baseline.ts so the baseline picks up the new grades.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CASES } from "./cases";
import { gradeCase } from "./harness";

type Turn = { role: string; content: string; name?: string };
const flow = process.argv[2] ?? ".claude/hillclimb/chat-routing";
const variants = process.argv.length > 3 ? process.argv.slice(3) : ["v1", "v2", "v3"];

(async () => {
  for (const v of variants) {
    const path = join(flow, v, "results.jsonl");
    const rows = readFileSync(path, "utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));
    let changed = 0;
    for (const row of rows) {
      const c = CASES.find((x) => x.id === row.prompt_id)!;
      const trace: Turn[] = JSON.parse(readFileSync(join(flow, v, "traces", `${row.prompt_id}_rep${row.rep}.json`), "utf8"));
      // This run's turns start after the last user turn (earlier ones are the case's history).
      const start = trace.map((t) => t.role).lastIndexOf("user") + 1;
      const own = trace.slice(start);
      const output = own.filter((t) => t.role === "assistant").map((t) => t.content).join("\n\n");
      const toolsUsed = own.filter((t) => t.role === "tool_call").map((t) => t.name!);
      const g = await gradeCase({ case: c }, { output, toolsUsed, stop_reason: row.stop_reason });
      if (g.grade.pass !== row.grade.pass) {
        console.log(`${v} ${row.prompt_id} rep${row.rep}: ${row.grade.pass} -> ${g.grade.pass} (${g.explanation.pass})`);
        changed++;
      }
      row.grade = g.grade;
      row.explanation = g.explanation;
    }
    writeFileSync(path, rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    console.log(`${v}: ${rows.length} rows re-graded, ${changed} changed`);
  }
})();
