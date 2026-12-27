import { z } from "zod";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { PeriodService } from "@/app/protected/transaction-manager/periodService";
import type { Period } from "@/app/protected/transaction-manager/types";
import { cardUsage, summaryRows } from "@/app/protected/transaction-manager/calculations";

// Per-card spend and utilization for a period. `spend` is net of cashback credited to the
// card, so it matches what the app's card panel shows.
function cardBreakdown(period: Period) {
  return period.cards.map((card) => {
    const { purchases, cashback, spend, utilizationPct } = cardUsage(card, period.transactions);
    return {
      name: card.name,
      limit: card.limit,
      purchases: Math.round(purchases * 100) / 100,
      cashback: Math.round(cashback * 100) / 100,
      spend,
      remaining: Math.round((card.limit - spend) * 100) / 100,
      utilizationPct: Math.round(utilizationPct * 10) / 10,
    };
  });
}

function periodSummary(period: Period) {
  return {
    id: period.id,
    name: period.name,
    createdAt: period.createdAt,
    bankTotal: period.bankTotal,
    totalSavings: period.totalSavings,
    transactionCount: period.transactions.length,
    summary: summaryRows(period.transactions, period.totalSavings),
    cards: cardBreakdown(period),
  };
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD.");

export function buildChatTools(periodService: PeriodService) {
  // Most recent first, matching listPeriodSummaries.
  const fetchAllPeriods = async (): Promise<Period[]> => {
    const summaries = await periodService.listPeriodSummaries();
    const fetched = await Promise.all(summaries.map((s) => periodService.getPeriod(s.id)));
    return fetched.filter((p): p is Period => p !== null);
  };

  const listPeriods = betaZodTool({
    name: "list_periods",
    description:
      "List all of the user's periods (id, name, createdAt), ordered most-recent first. " +
      "Call this first for any question that could span multiple periods, to resolve period names/dates to ids.",
    inputSchema: z.object({}),
    run: async () => {
      const summaries = await periodService.listPeriodSummaries();
      return JSON.stringify(summaries);
    },
  });

  const getPeriodSummary = betaZodTool({
    name: "get_period_summary",
    description:
      "Get aggregated totals for one period: bank total, savings, spend broken down by bank/cashback/debit/card and by " +
      "necessary/recreation category, transaction count, and per-card spend/limit/remaining/utilization. Use this " +
      "for any totals, aggregate, or card-utilization question (e.g. 'which card is closest to its limit') " +
      "rather than search_transactions.",
    inputSchema: z.object({
      period_id: z.string().describe("The period id, from list_periods."),
    }),
    run: async ({ period_id }) => {
      const period = await periodService.getPeriod(period_id);
      if (!period) {
        return JSON.stringify({ error: "Period not found." });
      }

      return JSON.stringify(periodSummary(period));
    },
  });

  const allPeriodSummaries = betaZodTool({
    name: "all_period_summaries",
    description:
      "Get the same totals as get_period_summary for EVERY period in one call, most recent first. Use this for " +
      "comparisons, trends, averages, and all-time totals across periods.",
    inputSchema: z.object({}),
    run: async () => JSON.stringify((await fetchAllPeriods()).map(periodSummary)),
  });

  const searchTransactions = betaZodTool({
    name: "search_transactions",
    description:
      "Look up specific transaction line items, optionally filtered by method, category, deposit type, " +
      "date range, amount range, or a text search. " +
      "Pass period_id to search within one period; omit it to search across ALL of the user's periods at once " +
      "(e.g. 'find every recreation purchase over $50, anywhere' — no need to call list_periods first for this). " +
      "Use get_period_summary instead when the user just wants totals.",
    inputSchema: z.object({
      period_id: z.string().optional().describe("The period id, from list_periods. Omit to search every period."),
      method: z.enum(["debit", "card", "bank"]).optional(),
      category: z.enum(["necessary", "recreation"]).optional(),
      bank_category: z
        .enum(["transfer", "salary", "cashback"])
        .optional()
        .describe("Deposit type; only matches bank deposits. For cashback, cardName is the card it was credited to."),
      date_from: isoDate.optional().describe("Earliest date to include, YYYY-MM-DD."),
      date_to: isoDate.optional().describe("Latest date to include, YYYY-MM-DD (inclusive)."),
      min_amount: z.number().optional().describe("Smallest amount to include, in USD."),
      max_amount: z.number().optional().describe("Largest amount to include, in USD."),
      search: z.string().optional().describe("Case-insensitive substring match against description/card name."),
      limit: z.number().int().min(1).max(200).optional().default(50),
    }),
    run: async ({
      period_id,
      method,
      category,
      bank_category,
      date_from,
      date_to,
      min_amount,
      max_amount,
      search,
      limit,
    }) => {
      const query = search?.trim().toLowerCase();
      const matchesFilter = (tx: Period["transactions"][number]) => {
        if (method && tx.method !== method) return false;
        if (category && tx.category !== category) return false;
        if (bank_category && tx.bankCategory !== bank_category) return false;
        const date = new Date(tx.createdAt).toISOString().slice(0, 10);
        if (date_from && date < date_from) return false;
        if (date_to && date > date_to) return false;
        if (min_amount !== undefined && tx.amount < min_amount) return false;
        if (max_amount !== undefined && tx.amount > max_amount) return false;
        if (query) {
          const haystack = `${tx.description} ${tx.cardName}`.toLowerCase();
          if (!haystack.includes(query)) return false;
        }
        return true;
      };

      let periods: Period[];
      if (period_id) {
        const period = await periodService.getPeriod(period_id);
        if (!period) {
          return JSON.stringify({ error: "Period not found." });
        }
        periods = [period];
      } else {
        periods = await fetchAllPeriods();
      }

      const matches = periods.flatMap((period) =>
        period.transactions.filter(matchesFilter).map((tx) => ({
          periodId: period.id,
          periodName: period.name,
          amount: tx.amount,
          method: tx.method,
          category: tx.category,
          bankCategory: tx.bankCategory,
          savingsAmount: tx.savingsAmount,
          cardName: tx.cardName,
          description: tx.description,
          createdAt: tx.createdAt,
        }))
      );

      matches.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
      const capped = matches.slice(0, limit);

      return JSON.stringify({
        totalMatches: matches.length,
        returned: capped.length,
        transactions: capped,
      });
    },
  });

  return [listPeriods, getPeriodSummary, allPeriodSummaries, searchTransactions];
}
