import { useCallback, useEffect } from 'react';

import { useAuthStore } from '@/features/auth/store/auth-store';
import {
  clearPracticeSlots,
  loadPracticeSlots,
  usePracticeSlotsStore,
} from '@/features/practice/store/practice-slots-store';

export function usePracticeSlots() {
  const authStatus = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.session?.userId ?? null);
  const state = usePracticeSlotsStore();

  const refresh = useCallback(async () => {
    if (!userId) {
      return [];
    }

    return loadPracticeSlots(userId, true);
  }, [userId]);

  useEffect(() => {
    if (authStatus === 'loading') {
      return;
    }

    if (!userId) {
      clearPracticeSlots();
      return;
    }

    void loadPracticeSlots(userId).catch((error) => {
      if (__DEV__) {
        console.error('[usePracticeSlots] Unable to load practice slots', error);
      }
    });
  }, [authStatus, userId]);

  const isCurrentUser = state.userId === userId;

  return {
    practiceSlots: isCurrentUser ? state.practiceSlots : [],
    isLoading: authStatus === 'loading' || (!!userId && (!isCurrentUser || state.isLoading)),
    isLoaded: !!userId && isCurrentUser && state.isLoaded,
    error: isCurrentUser ? state.error : null,
    refresh,
  };
}
