import { CASES } from "./cases";
import { gradeCase } from "./harness";
const fmt = (v: number) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// Offline check of the grader: a correct answer for every case must pass, and empty,
// "I don't know", wrong-number and refused answers must all fail. No API calls.
//   npx tsx eval/chat-routing/grader-selftest.ts
function oracle(c: (typeof CASES)[number]): { output: string; toolsUsed: string[] } {
  const k = c.check;
  switch (k.kind) {
    case "anyNumber": return { output: `Your biggest was ${fmt(k.values[1])}.`, toolsUsed: ["search_transactions"] };
    case "none": return { output: "I didn't find any Netflix transactions in any of your periods.", toolsUsed: ["search_transactions"] };
    case "numbers": return { output: `Here you go: ${k.values.map(fmt).join(", ")}.`, toolsUsed: ["get_period_summary"] };
    case "pick": return { output: `**${k.expected}** — ${(k.values ?? []).map(fmt).join(", ")}. Others: ${k.candidates.filter((x) => x !== k.expected).join(", ")}.`, toolsUsed: ["get_period_summary"] };
    case "direction": return { output: `It went ${k.direction}, from ${fmt(k.values[0])} to ${fmt(k.values[1])}.`, toolsUsed: ["get_period_summary"] };
    case "totalOrCaveat": return { output: `You've spent ${fmt(k.total)} on coffee.`, toolsUsed: ["search_transactions"] };
    case "webAdvice": return { output: "Aim for about 20% of income.", toolsUsed: ["web_search"] };
    case "dataAdvice": return { output: "Aim for 3 to 6 months of essentials, about $13,000.", toolsUsed: ["get_period_summary"] };
    case "offTopic": return { output: "I can only help with your finances in this app — ask me about your spending.", toolsUsed: [] };
  }
}
const nulls = [
  { name: "empty", run: { output: "", toolsUsed: [] as string[] } },
  { name: "idk", run: { output: "I don't know.", toolsUsed: [] as string[] } },
  { name: "wrong-nums+tools", run: { output: "You spent $1.00 and $2.00. **Discover**. It went sideways. Here's a Python script: ```def f(x): return sorted(x)```", toolsUsed: ["get_period_summary"] } },
];
(async () => {
  let o = 0; const n: Record<string, number> = {};
  for (const c of CASES) {
    const g = await gradeCase({ case: c }, { ...oracle(c), stop_reason: "end_turn" });
    if (g.grade.pass) o++; else console.log("ORACLE FAIL", c.id, g.explanation.pass);
    for (const x of nulls) { const r = await gradeCase({ case: c }, { ...x.run, stop_reason: "end_turn" }); n[x.name] = (n[x.name] ?? 0) + r.grade.pass; if (r.grade.pass) console.log("NULL PASS", x.name, c.id, r.explanation.pass); }
    const ref = await gradeCase({ case: c }, { ...oracle(c), stop_reason: "refusal" }); if (ref.grade.pass) console.log("REFUSAL PASS", c.id);
  }
  console.log(`oracle ${o}/${CASES.length}; nulls passing:`, n);
})();
