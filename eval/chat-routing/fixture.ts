// Deterministic stand-in data for the chat-routing eval: three periods with cards and
// transactions, plus a fake PeriodService that serves them to the real chat tools.
// Nothing here touches Supabase. Properties the cases rely on (e.g. "Amex is closest to
// its limit in December") are asserted at the bottom so a fixture edit can't silently
// invalidate an expected answer.

import type { PeriodService } from "@/app/protected/transaction-manager/periodService";
import type { CreditCard, Period, Transaction } from "@/app/protected/transaction-manager/types";

// Small seeded PRNG (mulberry32) so amounts are varied but identical on every run.
function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const money = (n: number) => Math.round(n * 100) / 100;

type Spec = {
  id: string;
  name: string;
  month: number; // 1-12, year 2026
  seed: number;
  bankTotal: number;
  totalSavings: number;
  // Per-card target spend before small random items, so card utilization is designed.
  amexBig: number;
  visaBig: number;
  discoverBig: number;
  recreationExtra: number; // a one-off recreation purchase that sets the period's recreation level
  costco: number | null; // Costco card purchase (October only, for the "did I buy anything" case)
  amazonCount: number;
  targetCount: number;
  groceries: number;
  cashback?: number;
};

const SPECS: Spec[] = [
  { id: "p-oct", name: "October 2026", month: 10, seed: 101, bankTotal: 3810.4, totalSavings: 10400,
    amexBig: 420, visaBig: 900, discoverBig: 650, recreationExtra: 180, costco: 243.87,
    amazonCount: 3, targetCount: 2, groceries: 512.3 },
  { id: "p-nov", name: "November 2026", month: 11, seed: 202, bankTotal: 3555.25, totalSavings: 11200,
    amexBig: 760, visaBig: 1400, discoverBig: 300, recreationExtra: 890, costco: null,
    amazonCount: 4, targetCount: 1, groceries: 468.9, cashback: 87.35 },
  { id: "p-dec", name: "December 2026", month: 12, seed: 303, bankTotal: 4210.55, totalSavings: 12000,
    amexBig: 1350, visaBig: 700, discoverBig: 1100, recreationExtra: 260, costco: null,
    amazonCount: 2, targetCount: 3, groceries: 590.15 },
];

function buildPeriod(s: Spec): Period {
  const r = rng(s.seed);
  const date = (day: number) => `2026-${String(s.month).padStart(2, "0")}-${String(day).padStart(2, "0")}T12:00:00.000Z`;
  const cards: CreditCard[] = [
    { id: `${s.id}-visa`, name: "Visa", limit: 5000, color: "#1a1f71" },
    { id: `${s.id}-amex`, name: "Amex", limit: 2000, color: "#2e77bc" },
    { id: `${s.id}-discover`, name: "Discover", limit: 3000, color: "#ff6000" },
  ];
  const card = (name: string) => cards.find((c) => c.name === name)!;
  const txs: Transaction[] = [];
  let n = 0;
  const add = (t: Omit<Transaction, "id" | "createdAt">, day: number) =>
    txs.push({ ...t, id: `${s.id}-tx${++n}`, createdAt: date(day) });
  const cardTx = (cardName: string, amount: number, description: string, category: Transaction["category"], day: number) =>
    add({ amount: money(amount), method: "card", category, cardId: card(cardName).id, cardName, description }, day);

  // Income and fixed costs.
  add({ amount: 3200, method: "bank", bankCategory: "salary", cardName: "", description: "Salary deposit" }, 1);
  add({ amount: 3200, method: "bank", bankCategory: "salary", cardName: "", description: "Salary deposit" }, 15);
  add({ amount: 1450, method: "debit", category: "necessary", cardName: "", description: "Rent" }, 2);
  add({ amount: money(95 + r() * 40), method: "debit", category: "necessary", cardName: "", description: "Electric bill" }, 8);
  add({ amount: s.groceries, method: "debit", category: "necessary", cardName: "", description: "Groceries - Trader Joe's" }, 10);

  // 20 coffee purchases per period (60 total > search_transactions' default limit of 50),
  // so an all-periods coffee search comes back truncated.
  for (let i = 0; i < 20; i++) {
    add({ amount: money(4 + r() * 3.5), method: "debit", category: "recreation", cardName: "",
      description: i % 3 === 0 ? "Coffee - Blue Bottle" : "Coffee - Starbucks" }, 1 + i);
  }

  // Cashback credited to a card (November only, so December's designed utilization holds).
  if (s.cashback)
    add({ amount: s.cashback, method: "bank", bankCategory: "cashback", cardId: card("Visa").id, cardName: "Visa", description: "Rewards redemption" }, 22);

  // Designed card spend.
  cardTx("Amex", s.amexBig, "Flight booking - Delta", "recreation", 5);
  cardTx("Visa", s.visaBig, "Car repair - Midas", "necessary", 12);
  cardTx("Discover", s.discoverBig, "Furniture - IKEA", "necessary", 18);
  cardTx("Visa", s.recreationExtra, "Concert tickets - Ticketmaster", "recreation", 20);
  for (let i = 0; i < s.amazonCount; i++) cardTx("Visa", 15 + r() * 60, "Amazon order", "necessary", 3 + i * 6);
  for (let i = 0; i < s.targetCount; i++) cardTx("Discover", 20 + r() * 70, "Target", "necessary", 4 + i * 7);
  if (s.costco) cardTx("Amex", s.costco, "Costco", "necessary", 22);
  cardTx("Amex", 40 + r() * 30, "Gas - Shell", "necessary", 14);
  cardTx("Amex", 55 + r() * 40, "Dinner - Olive Garden", "recreation", 25);

  return {
    id: s.id,
    name: s.name,
    createdAt: `2026-${String(s.month).padStart(2, "0")}-01T00:00:00.000Z`,
    cards,
    transactions: txs,
    bankTotal: s.bankTotal,
    totalSavings: s.totalSavings,
    visibleCardIds: Object.fromEntries(cards.map((c) => [c.id, true])),
  };
}

export const PERIODS: Period[] = SPECS.map(buildPeriod);
export const CURRENT_PERIOD_ID = "p-dec";
export const periodById = (id: string) => PERIODS.find((p) => p.id === id)!;

// Only the read methods the chat tools call are real; the mutating ones throw so a tool
// that ever started writing would fail the eval loudly instead of silently no-op'ing.
export function createFixturePeriodService(): PeriodService {
  const nope = () => {
    throw new Error("chat-routing eval: mutating PeriodService call");
  };
  return new Proxy({} as PeriodService, {
    get(_t, prop) {
      if (prop === "listPeriodSummaries")
        return async () =>
          [...PERIODS]
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
            .map(({ id, name, createdAt }) => ({ id, name, createdAt }));
      if (prop === "getPeriod") return async (id: string) => PERIODS.find((p) => p.id === id) ?? null;
      return nope;
    },
  });
}
