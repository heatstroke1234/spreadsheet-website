import { FormEvent, useState } from "react";
import { UserFacingError } from "../periodRepository";

type UsePeriodManagementParams = {
  onCreatePeriod: (name: string) => Promise<void>;
  onSwitchPeriod: (periodId: string) => void;
  onDeletePeriod: (periodId: string) => void;
  // Clears the page number and search so they don't carry over to another period.
  resetListView: () => void;
};

export function usePeriodManagement({
  onCreatePeriod,
  onSwitchPeriod,
  onDeletePeriod,
  resetListView,
}: UsePeriodManagementParams) {
  const [newPeriodName, setNewPeriodName] = useState("");
  const [periodDialogOpen, setPeriodDialogOpenState] = useState(false);
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);

  const setPeriodDialogOpen = (open: boolean) => {
    setError("");
    setPeriodDialogOpenState(open);
  };

  const handleCreatePeriod = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!newPeriodName.trim()) return;

    setError("");
    setIsLoading(true);
    try {
      await onCreatePeriod(newPeriodName.trim());
      setNewPeriodName("");
      setPeriodDialogOpen(false);
      resetListView();
    } catch (error) {
      console.error("Failed to create period:", error);
      setError(
        error instanceof UserFacingError ? error.message : "Could not create the period. Please try again."
      );
    } finally {
      setIsLoading(false);
    }
  };

  const handleSwitchPeriod = (periodId: string) => {
    onSwitchPeriod(periodId);
    resetListView();
  };

  const handleDeletePeriod = (periodId: string) => {
    onDeletePeriod(periodId);
  };

  return {
    newPeriodName,
    setNewPeriodName,
    periodDialogOpen,
    setPeriodDialogOpen,
    handleCreatePeriod,
    handleSwitchPeriod,
    handleDeletePeriod,
    isLoading,
    error,
  };
}
