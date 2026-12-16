import { create } from 'zustand';

import {
  getListeningHistory,
  type ListeningHistoryDay,
} from '@/features/listening/services/listening-history-service';

type WeeklyHistoryState = {
  userId: string | null;
  weekStart: string | null;
  days: ListeningHistoryDay[];
  isAvailable: boolean;
  isLoading: boolean;
  revision: number;
};

const initialState: WeeklyHistoryState = {
  userId: null,
  weekStart: null,
  days: [],
  isAvailable: false,
  isLoading: false,
  revision: 0,
};

export const useWeeklyListeningHistoryStore = create<WeeklyHistoryState>(() => initialState);

let requestVersion = 0;
let pendingRequest: { userId: string; weekStart: string; promise: Promise<void> } | null = null;

export function clearWeeklyListeningHistory() {
  requestVersion += 1;
  pendingRequest = null;
  useWeeklyListeningHistoryStore.setState(initialState);
}

export function invalidateWeeklyListeningHistory(userId: string) {
  const state = useWeeklyListeningHistoryStore.getState();

  if (state.userId !== userId) {
    return;
  }

  requestVersion += 1;
  pendingRequest = null;
  useWeeklyListeningHistoryStore.setState({
    isAvailable: false,
    isLoading: false,
    revision: state.revision + 1,
  });
}

export function loadWeeklyListeningHistory(userId: string, weekStart: string, weekEnd: string) {
  const state = useWeeklyListeningHistoryStore.getState();
  const isCurrentWeek = state.userId === userId && state.weekStart === weekStart;

  if (isCurrentWeek && state.isAvailable) {
    return Promise.resolve();
  }

  if (pendingRequest?.userId === userId && pendingRequest.weekStart === weekStart) {
    return pendingRequest.promise;
  }

  const version = ++requestVersion;
  useWeeklyListeningHistoryStore.setState({
    userId,
    weekStart,
    days: isCurrentWeek ? state.days : [],
    isAvailable: false,
    isLoading: true,
  });

  const promise = getListeningHistory(weekStart, weekEnd)
    .then((days) => {
      if (version === requestVersion) {
        useWeeklyListeningHistoryStore.setState({ days, isAvailable: true, isLoading: false });
      }
    })
    .catch((error: unknown) => {
      if (version === requestVersion) {
        useWeeklyListeningHistoryStore.setState({ isAvailable: false, isLoading: false });
      }

      if (__DEV__) {
        console.error('[weeklyListeningHistory] Unable to load listening history', error);
      }
    })
    .finally(() => {
      if (version === requestVersion) {
        pendingRequest = null;
      }
    });

  pendingRequest = { userId, weekStart, promise };
  return promise;
}
