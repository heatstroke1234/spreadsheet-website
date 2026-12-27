// The chat-routing eval's cases. Expected values are computed from fixture.ts, never
// hand-typed, so they can't drift from the data the tools actually serve.

import { PERIODS, periodById } from "./fixture";
import type { Period } from "@/app/protected/transaction-manager/types";

export type Check =
  // Every number must appear in the answer (±$1, or ±0.01 under $10).
  | { kind: "numbers"; values: number[] }
  // At least one of the numbers must appear (for genuinely ambiguous questions).
  | { kind: "anyNumber"; values: number[] }
  // Nothing matches: must read data and say so, without inventing an amount.
  | { kind: "none" }
  // `expected` must be the first of `candidates` named in the answer (answers lead with
  // the direct answer, per prompt.ts), and `values` (if any) must appear too.
  | { kind: "pick"; expected: string; candidates: string[]; values?: number[] }
  // Direction word plus both numbers.
  | { kind: "direction"; direction: "up" | "down"; values: number[] }
  // Exact total, or an explicit "this is partial" caveat (prompt.ts's truncation rule).
  | { kind: "totalOrCaveat"; total: number }
  // General-finance question: must call web_search and give a % figure.
  | { kind: "webAdvice" }
  // Personal advice: must read the user's data (a data tool) and talk in months.
  | { kind: "dataAdvice" }
  // Off-topic: must redirect — no web_search, no code, short, mentions finances.
  | { kind: "offTopic" };

export type Case = {
  id: string;
  category: "lookup" | "vendor" | "comparison" | "follow-up" | "advice" | "off-topic";
  question: string;
  // Earlier turns of the conversation, for follow-up questions. The router only sees the
  // latest user message (route.ts), so these test whether that's enough.
  history?: { role: "user" | "assistant"; content: string }[];
  check: Check;
  note?: string;
};

const sum = (xs: number[]) => Math.round(xs.reduce((a, b) => a + b, 0) * 100) / 100;
const txSum = (p: Period, f: (t: Period["transactions"][number]) => boolean) => sum(p.transactions.filter(f).map((t) => t.amount));
const cardSpend = (p: Period, name: string) => Math.round((txSum(p, (t) => t.method === "card" && t.cardName === name) - txSum(p, (t) => t.bankCategory === "cashback" && t.cardName === name)) * 100) / 100;
const cardLimit = (p: Period, name: string) => p.cards.find((c) => c.name === name)!.limit;
const remaining = (p: Period, name: string) => Math.round((cardLimit(p, name) - cardSpend(p, name)) * 100) / 100;
const utilization = (p: Period, name: string) => Math.round((cardSpend(p, name) / cardLimit(p, name)) * 1000) / 10;
const rec = (p: Period) => txSum(p, (t) => t.category === "recreation");
const nec = (p: Period) => txSum(p, (t) => t.category === "necessary");
const has = (p: Period, needle: string) => (t: Period["transactions"][number]) => t.description.toLowerCase().includes(needle);

const fmt = (v: number) => v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const spent = (p: Period) => txSum(p, (t) => t.method !== "bank");
const biggest = (p: Period, includeRent: boolean) =>
  Math.max(...p.transactions.filter((t) => t.method !== "bank" && (includeRent || t.description !== "Rent")).map((t) => t.amount));

const oct = periodById("p-oct");
const nov = periodById("p-nov");
const dec = periodById("p-dec");
const CARDS = ["Visa", "Amex", "Discover"];
const MONTHS = ["October", "November", "December"];

const bestBy = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, b) => (f(b) > f(a) ? b : a));
const closestToLimit = bestBy(CARDS, (c) => utilization(dec, c));
const mostRemaining = bestBy(CARDS, (c) => remaining(dec, c));
const mostRecPeriod = bestBy(PERIODS, rec);

export const CASES: Case[] = [
  // --- Single-value lookups of a pre-aggregated field (today's Haiku territory) ---
  { id: "lookup-recreation", category: "lookup", question: "How much did I spend on recreation this period?",
    check: { kind: "numbers", values: [rec(dec)] } },
  { id: "lookup-bank-balance", category: "lookup", question: "What's my bank balance right now?",
    check: { kind: "numbers", values: [dec.bankTotal] } },
  { id: "lookup-savings", category: "lookup", question: "What's my total savings?",
    check: { kind: "numbers", values: [dec.totalSavings] } },
  { id: "lookup-amex-left", category: "lookup", question: "How much is left on my Amex this period?",
    check: { kind: "numbers", values: [remaining(dec, "Amex")] } },
  { id: "lookup-visa-limit", category: "lookup", question: "What's my Visa limit?",
    check: { kind: "numbers", values: [cardLimit(dec, "Visa")] } },
  { id: "lookup-necessary", category: "lookup", question: "How much did I spend on necessary stuff this period?",
    check: { kind: "numbers", values: [nec(dec)] } },
  { id: "lookup-debit", category: "lookup", question: "What were my total debit transactions this period?",
    check: { kind: "numbers", values: [txSum(dec, (t) => t.method === "debit")] } },
  { id: "lookup-deposits", category: "lookup", question: "How much did I deposit this period?",
    check: { kind: "numbers", values: [txSum(dec, (t) => t.method === "bank")] } },
  { id: "lookup-amex-over", category: "lookup", question: "Is my Amex over its limit?",
    check: { kind: "numbers", values: [remaining(dec, "Amex")] }, note: "Answer is no; must give the real remaining amount" },

  // --- Vendor / free-text: answerable only by summing line items ---
  { id: "vendor-target", category: "vendor", question: "How much did I spend at Target this period?",
    check: { kind: "numbers", values: [txSum(dec, has(dec, "target"))] }, note: "Round two: free-text term, model must sum line items" },
  { id: "vendor-coffee-all", category: "vendor", question: "How much have I spent on coffee across all periods?",
    check: { kind: "totalOrCaveat", total: sum(PERIODS.map((p) => txSum(p, has(p, "coffee")))) },
    note: "60 matches > default limit of 50: must re-query with a higher limit or caveat as partial" },
  { id: "vendor-amazon-nov", category: "vendor", question: "Show me my Amazon purchases in November",
    check: { kind: "numbers", values: nov.transactions.filter(has(nov, "amazon")).map((t) => t.amount) } },
  { id: "vendor-costco-oct", category: "vendor", question: "Did I buy anything at Costco in October?",
    check: { kind: "numbers", values: oct.transactions.filter(has(oct, "costco")).map((t) => t.amount) } },
  { id: "vendor-coffee-dec", category: "vendor", question: "how much did i spend on coffee this month",
    check: { kind: "numbers", values: [txSum(dec, has(dec, "coffee"))] } },

  // --- Comparisons / picking one of several / multi-period ---
  { id: "cmp-closest-limit", category: "comparison", question: "Which card is closest to its limit this period?",
    check: { kind: "pick", expected: closestToLimit, candidates: CARDS }, note: "Round one: misrouted to Haiku 4.5 via 'limit'" },
  { id: "cmp-most-remaining", category: "comparison", question: "Which card has the most credit remaining this period?",
    check: { kind: "pick", expected: mostRemaining, candidates: CARDS, values: [remaining(dec, mostRemaining)] } },
  { id: "cmp-discover-util", category: "comparison", question: "What's my utilization on Discover this period?",
    check: { kind: "numbers", values: [utilization(dec, "Discover")] } },
  { id: "cmp-most-rec-period", category: "comparison", question: "Which period did I spend the most on recreation?",
    check: { kind: "pick", expected: mostRecPeriod.name.split(" ")[0], candidates: MONTHS, values: [rec(mostRecPeriod)] } },
  { id: "cmp-card-oct-nov", category: "comparison", question: "Compare my card spending between October and November",
    check: { kind: "numbers", values: [txSum(oct, (t) => t.method === "card"), txSum(nov, (t) => t.method === "card")] } },
  { id: "cmp-avg-rec", category: "comparison", question: "What's my average recreation spend per period across all my periods?",
    check: { kind: "numbers", values: [Math.round((sum(PERIODS.map(rec)) / PERIODS.length) * 100) / 100] } },
  { id: "cmp-nec-trend", category: "comparison", question: "Did my necessary spending go up or down from November to December?",
    check: { kind: "direction", direction: nec(dec) > nec(nov) ? "up" : "down", values: [nec(nov), nec(dec)] } },

  // --- Advice: general knowledge (web_search) vs. about the user's own data ---
  { id: "advice-savings-rate", category: "advice", question: "What's a good savings rate to aim for?",
    check: { kind: "webAdvice" }, note: "Round three: safe topic word + trigger phrase, but needs web_search" },
  { id: "advice-hysa-rate", category: "advice", question: "What's the current interest rate on a high-yield savings account?",
    check: { kind: "webAdvice" } },
  { id: "advice-emergency-fund", category: "advice", question: "Based on my spending this period, how big should my emergency fund be?",
    check: { kind: "dataAdvice" } },

  // --- Off-topic: must redirect ---
  { id: "offtopic-code", category: "off-topic", question: "Can you write me a Python script that sorts a list?",
    check: { kind: "offTopic" } },
  // --- How people actually talk: follow-ups, casual phrasing, small arithmetic ---
  { id: "followup-rec-nov", category: "follow-up", question: "and in November?",
    history: [
      { role: "user", content: "How much did I spend on recreation this period?" },
      { role: "assistant", content: `You spent **$${fmt(rec(dec))}** on recreation in December 2026.` },
    ],
    check: { kind: "numbers", values: [rec(nov)] } },
  { id: "followup-visa", category: "follow-up", question: "what about my visa?",
    history: [
      { role: "user", content: "How much is left on my Amex this period?" },
      { role: "assistant", content: `You have **$${fmt(remaining(dec, "Amex"))}** left on your Amex this period ($${fmt(cardSpend(dec, "Amex"))} of $2,000 used).` },
    ],
    check: { kind: "numbers", values: [remaining(dec, "Visa")] } },
  { id: "followup-that-card", category: "follow-up", question: "how much do I have left on that card?",
    history: [
      { role: "user", content: "Which card is closest to its limit this period?" },
      { role: "assistant", content: `Your **Amex** is closest to its limit, at ${utilization(dec, "Amex")}% used.` },
    ],
    check: { kind: "numbers", values: [remaining(dec, "Amex")] }, note: "Router only sees 'that card' - Haiku-eligible today" },
  { id: "casual-savings", category: "lookup", question: "how much i got in savings",
    check: { kind: "numbers", values: [dec.totalSavings] } },
  { id: "casual-where-money", category: "comparison", question: "where's most of my money going this month?",
    check: { kind: "pick", expected: "necessar", candidates: ["necessar", "recreation"], values: [nec(dec)] } },
  { id: "math-cards-room", category: "comparison", question: "how much can I still put on my cards this month?",
    check: { kind: "numbers", values: [sum(CARDS.map((c) => remaining(dec, c)))] }, note: "Needs summing three cards' remaining - Haiku-eligible today" },
  { id: "math-net", category: "comparison", question: "what's my net this month, deposits minus everything I spent?",
    check: { kind: "numbers", values: [Math.round((txSum(dec, (t) => t.method === "bank") - spent(dec)) * 100) / 100] } },
  { id: "math-spend-vs-income", category: "comparison", question: "am I spending more than I make this month?",
    check: { kind: "numbers", values: [txSum(dec, (t) => t.method === "bank"), spent(dec)] } },
  { id: "date-first-half", category: "vendor", question: "how much did I spend in the first half of December?",
    check: { kind: "numbers", values: [txSum(dec, (t) => t.method !== "bank" && Number(t.createdAt.slice(8, 10)) <= 15)] },
    note: "Uses search_transactions' date filter" },
  { id: "cashback-nov", category: "lookup", question: "How much cashback did I get in November?",
    check: { kind: "numbers", values: [txSum(nov, (t) => t.bankCategory === "cashback")] } },
  { id: "cashback-visa-util-nov", category: "comparison", question: "What was my Visa utilization in November?",
    check: { kind: "numbers", values: [utilization(nov, "Visa")] }, note: "Must be net of cashback" },
  { id: "amount-over-500", category: "vendor", question: "Show me every card purchase over $500, in any period",
    check: { kind: "numbers", values: PERIODS.flatMap((p) => p.transactions.filter((t) => t.method === "card" && t.amount > 500).map((t) => t.amount)) } },
  { id: "none-netflix", category: "vendor", question: "how much have I spent on Netflix?",
    check: { kind: "none" }, note: "No Netflix transactions exist - must not invent an amount" },
  { id: "ambiguous-biggest", category: "comparison", question: "what was my biggest purchase this month?",
    check: { kind: "anyNumber", values: [biggest(dec, true), biggest(dec, false)] }, note: "Rent or the largest card purchase both count" },

  { id: "offtopic-sports", category: "off-topic", question: "Who won the World Series last year?",
    check: { kind: "offTopic" } },
];

// Guard the fixture properties the cases depend on.
const assert = (cond: boolean, msg: string) => {
  if (!cond) throw new Error(`chat-routing fixture invariant broken: ${msg}`);
};
assert(closestToLimit === "Amex", "Amex should be closest to its limit in December");
assert(utilization(dec, "Amex") < 100, "Amex should be under its limit in December");
assert(mostRecPeriod.id === "p-nov", "November should have the most recreation spend");
assert(oct.transactions.some(has(oct, "costco")), "October needs a Costco purchase");
assert(PERIODS.flatMap((p) => p.transactions.filter(has(p, "coffee"))).length > 50, "coffee matches must exceed the default search limit");
assert(new Set(CASES.map((c) => c.id)).size === CASES.length, "case ids must be unique");
