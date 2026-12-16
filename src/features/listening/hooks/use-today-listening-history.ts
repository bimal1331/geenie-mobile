import { useWeeklyListeningHistory } from '@/features/listening/hooks/use-weekly-listening-history';

export function useTodayListeningHistory() {
  const { today, days, isLoading, isAvailable } = useWeeklyListeningHistory();

  return {
    plays: days.find((day) => day.date === today)?.plays ?? [],
    isLoading,
    isAvailable,
  };
}
