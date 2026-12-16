import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';

import { useAuthStore } from '@/features/auth/store/auth-store';
import {
  clearWeeklyListeningHistory,
  loadWeeklyListeningHistory,
  useWeeklyListeningHistoryStore,
} from '@/features/listening/store/weekly-listening-history-store';
import { getLocalDateKey } from '@/features/listening/utils/local-date';

export function useWeeklyListeningHistory() {
  const authStatus = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.session?.userId ?? null);
  const history = useWeeklyListeningHistoryStore();
  const [today, setToday] = useState(() => getLocalDateKey(new Date()));

  const week = useMemo(() => {
    const date = new Date(`${today}T12:00:00`);
    const monday = new Date(date);
    monday.setDate(date.getDate() - ((date.getDay() + 6) % 7));

    return Array.from({ length: 7 }, (_, index) => {
      const day = new Date(monday);
      day.setDate(monday.getDate() + index);
      return day;
    });
  }, [today]);

  const weekStart = getLocalDateKey(week[0]);
  const weekEnd = getLocalDateKey(week[6]);

  useFocusEffect(useCallback(() => {
    setToday(getLocalDateKey(new Date()));

    if (authStatus === 'ready' && userId) {
      void loadWeeklyListeningHistory(userId, weekStart, weekEnd);
    }
  }, [authStatus, userId, weekStart, weekEnd]));

  useEffect(() => {
    const updateDate = () => setToday(getLocalDateKey(new Date()));
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        updateDate();
      }
    });
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const timer = setTimeout(updateDate, midnight.getTime() - now.getTime() + 100);

    return () => {
      subscription.remove();
      clearTimeout(timer);
    };
  }, [today]);

  useEffect(() => {
    if (authStatus === 'loading') {
      return;
    }

    if (!userId) {
      clearWeeklyListeningHistory();
      return;
    }

    void loadWeeklyListeningHistory(userId, weekStart, weekEnd);
  }, [authStatus, userId, weekStart, weekEnd, history.revision]);

  const isCurrentWeek = history.userId === userId && history.weekStart === weekStart;

  return {
    today,
    week,
    days: isCurrentWeek ? history.days : [],
    isAvailable: isCurrentWeek && history.isAvailable,
    isLoading: isCurrentWeek && history.isLoading,
  };
}
