import { useCallback } from 'react';
import { useFocusEffect } from 'expo-router';

import { useAuthStore } from '@/features/auth/store/auth-store';
import {
  invalidateSavedBundles,
  loadSavedBundles,
  useSavedBundlesStore,
} from '@/features/bundles/store/saved-bundles-store';

export function useSavedBundles() {
  const authStatus = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.session?.userId ?? null);
  const state = useSavedBundlesStore();

  useFocusEffect(useCallback(() => {
    if (authStatus === 'ready' && userId) {
      void loadSavedBundles(userId);
    }
  }, [authStatus, userId, state.revision]));

  const refresh = useCallback(() => {
    if (userId) {
      invalidateSavedBundles(userId);
    }
  }, [userId]);

  const isCurrentUser = state.userId === userId;

  return {
    bundles: isCurrentUser ? state.bundles : [],
    isLoading: authStatus !== 'ready' || Boolean(
      userId && (!isCurrentUser || state.isLoading || (!state.isValid && !state.error)),
    ),
    error: isCurrentUser ? state.error : null,
    refresh,
  };
}
