// Shared between the server (route.ts, for validating the incoming request) and the
// client (chat-panel.tsx, for rendering the picker) — runtime data, not type-only.

export const CHAT_MODELS = [
  {
    id: "claude-opus-5-6",
    label: "Opus 5.6",
    description: "Most capable — best for complex or multi-period analysis",
    supportsAdaptiveThinking: true,
    supportsDynamicWebSearch: true,
    supportsServerSideFallback: true,
  },
  {
    id: "claude-sonnet-5-6",
    label: "Sonnet 5.6",
    description: "Faster and cheaper, nearly as capable",
    supportsAdaptiveThinking: true,
    supportsDynamicWebSearch: true,
    supportsServerSideFallback: true,
  },
  {
    // Unlike Haiku 4.5, Haiku 5.5 accepts adaptive thinking, output_config.effort and
    // web_search_20260318 (confirmed live, 2026-12-18) — but it has no server-side
    // refusal fallback: `fallbacks: "default"` does nothing and an explicit fallback
    // list 400s, so a refusal here is surfaced to the user as-is.
    id: "claude-haiku-5-5",
    label: "Haiku 5.5",
    description: "Fastest and cheapest — best for quick lookups",
    supportsAdaptiveThinking: true,
    supportsDynamicWebSearch: true,
    supportsServerSideFallback: false,
  },
] as const;

export type ChatModelId = (typeof CHAT_MODELS)[number]["id"];

export function isChatModelId(value: unknown): value is ChatModelId {
  return typeof value === "string" && CHAT_MODELS.some((m) => m.id === value);
}

// What the client can request: a specific model, or "auto" to let the server pick one
// per-message via classifyModel() below.
export type ChatModelSelection = ChatModelId | "auto";

export const DEFAULT_CHAT_MODEL_SELECTION: ChatModelSelection = "auto";

export function isChatModelSelection(value: unknown): value is ChatModelSelection {
  return value === "auto" || isChatModelId(value);
}

// Question patterns that call for reasoning/synthesis across multiple periods, cards, or
// tool results: period-level comparisons ("which period had the highest spend") and
// card-level ones ("which card is closest to its limit"), i.e. reading several items
// and picking one out rather than relaying one number. These escalate Auto to Sonnet.
const ESCALATION_SIGNALS = [
  "compare",
  "comparison",
  "trend",
  "across all",
  "all periods",
  "average",
  "over time",
  "history",
  "historical",
  "versus",
  " vs ",
  "highest",
  "lowest",
  "biggest",
  "smallest",
  "increase",
  "decrease",
  "change over",
  "growth",
  "each period",
  "every period",
  "which period",
  "which card",
  "which one",
  "closest",
  "furthest",
  "nearest",
  "utilization",
  "most",
  "least",
  "rank",
  "maxed out",
  "over budget",
  "under budget",
  "pattern",
  "correlat",
];

/**
 * Picks a model when the client requests "auto": a zero-latency keyword heuristic on the
 * latest user message, no extra API call.
 *
 * Haiku 5.5 is the default. Comparison / multi-period / multi-card language (and any
 * "which ..." question) escalates to Sonnet 5.6 as a safety margin where real data is
 * messier than test data. Auto never picks Opus 5.6; it stays available as a manual pick.
 *
 * Why Haiku by default: in the chat-routing eval (eval/chat-routing/, 2026-12-18; 37
 * questions x 2 runs on stand-in data), Haiku 5.5, Sonnet 5.5 and Opus 5.5 all answered
 * every question correctly, including the three cases behind the old Haiku 4.5
 * guardrails, follow-ups whose meaning lives in earlier turns, and multi-step arithmetic.
 * (Sonnet and Opus have since moved to 5.6, which that run did not cover.)
 * Haiku was ~20x cheaper per question and the fastest at the median. Re-run that eval
 * before loosening or tightening this, and add any real question the chat gets wrong
 * to eval/chat-routing/cases.ts.
 */
export function classifyModel(question: string): ChatModelId {
  // Pad so boundary-sensitive signals (e.g. " vs ") match consistently even when the
  // relevant word is the very first or last one in the sentence.
  const q = ` ${question.toLowerCase()} `;

  // "which" almost always means picking the best/closest among several items, even when
  // it doesn't match one of the explicit phrases above.
  if (q.includes("which") || ESCALATION_SIGNALS.some((signal) => q.includes(signal))) {
    return "claude-sonnet-5-6";
  }

  return "claude-haiku-5-5";
}
