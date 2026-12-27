import { FormEvent, useState } from "react";
import { totalsEffect } from "../calculations";
import { BankCategory, CreditCard, Transaction } from "../types";

type UseTransactionFormParams = {
  cards: CreditCard[];
  transactions: Transaction[];
  bankTotal: number;
  totalSavings: number;
  periodId?: string;
  createTransaction?: (periodId: string, transaction: Transaction) => Promise<Transaction>;
  updateTransaction?: (transactionId: string, transaction: Partial<Transaction>) => Promise<Transaction>;
  deleteTransaction?: (transactionId: string) => Promise<void>;
  updatePeriodTotals?: (periodId: string, totals: { bankTotal?: number; totalSavings?: number }) => Promise<void>;
};

const toCents = (value: number) => Math.round(value * 100) / 100;

const TOTALS_ERROR = "The transaction change was saved, but the bank balance could not be updated.";

// The callbacks save to the database and then update PeriodManager's state, which flows back
// down as props. So a failed save changes nothing on screen, and the running totals are only
// touched once the transaction itself has been saved.
export function useTransactionForm({
  cards,
  transactions,
  bankTotal,
  totalSavings,
  periodId,
  createTransaction,
  updateTransaction,
  deleteTransaction: deleteTransactionFn,
  updatePeriodTotals,
}: UseTransactionFormParams) {
  const [txAmount, setTxAmount] = useState("");
  const [txDescription, setTxDescription] = useState("");
  const [txMethod, setTxMethod] = useState<"debit" | "card" | "bank">("debit");
  const [txCategory, setTxCategory] = useState<"necessary" | "recreation">("necessary");
  const [txBankCategory, setTxBankCategory] = useState<BankCategory>("transfer");
  const [txSavingsPercent, setTxSavingsPercent] = useState("0");
  const [txCardId, setTxCardId] = useState<string>("");
  const [txDialogOpen, setTxDialogOpen] = useState(false);
  const [editingTxId, setEditingTxId] = useState<string>("");
  const [isLoading, setIsLoading] = useState(false);
  const [deletingTxIds, setDeletingTxIds] = useState<Set<string>>(new Set());
  const [formError, setFormError] = useState("");
  const [listError, setListError] = useState("");

  const resetTransactionForm = () => {
    setFormError("");
    setEditingTxId("");
    setTxAmount("");
    setTxDescription("");
    setTxMethod("debit");
    setTxCategory("necessary");
    setTxCardId("");
    setTxBankCategory("transfer");
    setTxSavingsPercent("0");
  };

  const onTxDialogOpenChange = (open: boolean) => {
    setTxDialogOpen(open);
    if (!open) {
      resetTransactionForm();
    }
  };

  // Applies the difference between an old and a new version of a transaction to the totals.
  const applyTotals = async (before?: Transaction, after?: Transaction) => {
    if (!updatePeriodTotals || !periodId) return;
    const none = { bank: 0, savings: 0 };
    const old = before ? totalsEffect(before) : none;
    const next = after ? totalsEffect(after) : none;
    await updatePeriodTotals(periodId, {
      bankTotal: toCents(bankTotal - old.bank + next.bank),
      totalSavings: toCents(totalSavings - old.savings + next.savings),
    });
  };

  const addTransaction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!periodId || !createTransaction || !updateTransaction) return;

    const amount = Number(txAmount);
    if (Number.isNaN(amount) || amount <= 0) {
      setFormError("Enter an amount greater than zero.");
      return;
    }

    const description = txDescription.trim();
    if (!description) {
      setFormError("Enter a description.");
      return;
    }

    const isBank = txMethod === "bank";
    const usesCard = txMethod === "card" || (isBank && txBankCategory === "cashback");
    const card = usesCard ? cards.find((item) => item.id === txCardId) : undefined;
    if (usesCard && !card) {
      setFormError("Choose a card.");
      return;
    }

    const savingsAmount =
      isBank && txBankCategory === "salary"
        ? toCents(amount * (Math.max(0, Math.min(100, Number(txSavingsPercent) || 0)) / 100))
        : 0;

    const fields = {
      amount,
      method: txMethod,
      category: isBank ? undefined : txCategory,
      bankCategory: isBank ? txBankCategory : undefined,
      savingsAmount: savingsAmount > 0 ? savingsAmount : undefined,
      cardId: card?.id,
      cardName: card?.name ?? (isBank ? "Bank Deposit" : "Debit"),
      description,
    };

    setFormError("");
    setListError("");
    setIsLoading(true);
    try {
      const before = editingTxId ? transactions.find((tx) => tx.id === editingTxId) : undefined;
      let after: Transaction;
      try {
        after = editingTxId
          ? await updateTransaction(editingTxId, fields)
          : await createTransaction(periodId, {
              ...fields,
              id: crypto.randomUUID(),
              createdAt: new Date().toISOString(),
            });
      } catch (error) {
        console.error("Failed to save transaction:", error);
        setFormError("Could not save the transaction. Nothing was changed. Please try again.");
        return;
      }

      try {
        await applyTotals(before, after);
      } catch (error) {
        console.error("Failed to update period totals:", error);
        setListError(TOTALS_ERROR);
      }

      resetTransactionForm();
      setTxDialogOpen(false);
    } finally {
      setIsLoading(false);
    }
  };

  const startEditTransaction = (tx: Transaction) => {
    setEditingTxId(tx.id);
    setTxAmount(String(tx.amount));
    setTxDescription(tx.description);
    setTxMethod(tx.method);
    setTxCategory(tx.category ?? "necessary");
    setTxCardId(tx.cardId ?? "");
    setTxBankCategory(tx.bankCategory ?? "transfer");
    setTxSavingsPercent(
      tx.savingsAmount && tx.amount > 0 ? String(Math.round((tx.savingsAmount / tx.amount) * 100)) : "0"
    );
    setTxDialogOpen(true);
  };

  const deleteTransaction = async (txId: string) => {
    const tx = transactions.find((item) => item.id === txId);
    // One at a time: each delete computes the new balance from the current one.
    if (!tx || !deleteTransactionFn || deletingTxIds.size > 0) return;

    setListError("");
    setDeletingTxIds(new Set([txId]));
    try {
      try {
        await deleteTransactionFn(txId);
      } catch (error) {
        console.error("Failed to delete transaction:", error);
        setListError("Could not delete the transaction. Nothing was changed. Please try again.");
        return;
      }
      try {
        await applyTotals(tx, undefined);
      } catch (error) {
        console.error("Failed to update period totals:", error);
        setListError(TOTALS_ERROR);
      }
    } finally {
      setDeletingTxIds(new Set());
    }
  };

  return {
    txAmount,
    setTxAmount,
    txDescription,
    setTxDescription,
    txMethod,
    setTxMethod,
    txCategory,
    setTxCategory,
    txBankCategory,
    setTxBankCategory,
    txSavingsPercent,
    setTxSavingsPercent,
    txCardId,
    setTxCardId,
    txDialogOpen,
    editingTxId,
    addTransaction,
    startEditTransaction,
    onTxDialogOpenChange,
    deleteTransaction,
    // Also busy while a delete is in flight, since both write the same running totals.
    isLoading: isLoading || deletingTxIds.size > 0,
    deletingTxIds,
    formError,
    listError,
  };
}
