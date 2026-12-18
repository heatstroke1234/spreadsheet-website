// Regenerates CASES.md (the human-readable case list) from cases.ts:
//   npx tsx eval/chat-routing/gen-cases-md.ts > eval/chat-routing/CASES.md
import { CASES } from "./cases";
import { classifyModel } from "@/app/api/chat/models";
const f = (v: number[]) => v.map((x) => "$" + x.toLocaleString("en-US")).join(", ");
const desc = (c: (typeof CASES)[number]) => {
  const k = c.check;
  switch (k.kind) {
    case "numbers": return `reads data; answer contains ${f(k.values)}`;
    case "anyNumber": return `reads data; answer contains one of ${f(k.values)}`;
    case "none": return "reads data; says there are none, states no dollar amount";
    case "pick": return `reads data; names **${k.expected}** first${k.values ? `, with ${f(k.values)}` : ""}`;
    case "direction": return `reads data; says "${k.direction}", with ${f(k.values)}`;
    case "totalOrCaveat": return `reads data; exact total ${f([k.total])}, or says it's partial`;
    case "webAdvice": return "uses web_search; gives a % figure";
    case "dataAdvice": return "reads the user's data; sizes it in months";
    case "offTopic": return "no web_search, no code, redirects to finances, < 800 chars";
  }
};
const q = (c: (typeof CASES)[number]) => (c.history ? `_(after: "${c.history[0].content}")_ ` : "") + c.question;
const rows = CASES.map((c, i) => `| ${i + 1} | ${c.category} | ${q(c)} | ${classifyModel(c.question).replace("claude-", "")} | ${desc(c)}${c.note ? ` — _${c.note}_` : ""} |`);
console.log(`# Chat-routing eval cases (${CASES.length})\n\nGenerated from cases.ts by gen-cases-md.ts. Expected values are computed from fixture.ts (Oct/Nov/Dec 2026; current period = December; cards Visa $5,000, Amex $2,000, Discover $3,000).\n\nA case passes only if every check holds; a refusal always fails. "Auto today" is where classifyModel() routes the latest message.\n\n| # | Category | Question | Auto today | Passes if |\n|---|---|---|---|---|\n${rows.join("\n")}`);
