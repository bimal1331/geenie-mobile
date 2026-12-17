import { create } from 'zustand';

import { useAuthStore } from '@/features/auth/store/auth-store';
import { listSavedBundles } from '@/features/bundles/services/bundle-service';
import type { BundleSummary } from '@/features/bundles/types';

type SavedBundlesState = {
  userId: string | null;
  bundles: BundleSummary[];
  isValid: boolean;
  isLoading: boolean;
  error: string | null;
  revision: number;
};

const initialState: SavedBundlesState = {
  userId: null,
  bundles: [],
  isValid: false,
  isLoading: false,
  error: null,
  revision: 0,
};

export const useSavedBundlesStore = create<SavedBundlesState>(() => initialState);

let generation = 0;
let currentUserId = useAuthStore.getState().session?.userId ?? null;
let pendingRequest: { userId: string; promise: Promise<void> } | null = null;

function clearSavedBundles() {
  generation += 1;
  pendingRequest = null;
  useSavedBundlesStore.setState(initialState);
}

// Saved bundles and their access flags belong to a particular account.
useAuthStore.subscribe((auth) => {
  if (auth.status !== 'ready') {
    return;
  }

  const userId = auth.session?.userId ?? null;
  if (userId !== currentUserId) {
    currentUserId = userId;
    clearSavedBundles();
  }
});

export function invalidateSavedBundles(userId: string) {
  if (useAuthStore.getState().session?.userId !== userId) {
    return;
  }

  generation += 1;
  pendingRequest = null;
  useSavedBundlesStore.setState((state) => ({
    isValid: false,
    isLoading: false,
    error: null,
    revision: state.revision + 1,
  }));
}

export function loadSavedBundles(userId: string): Promise<void> {
  const state = useSavedBundlesStore.getState();

  if (state.userId === userId && state.isValid) {
    return Promise.resolve();
  }

  if (pendingRequest?.userId === userId) {
    return pendingRequest.promise;
  }

  const requestGeneration = ++generation;
  useSavedBundlesStore.setState({
    userId,
    bundles: state.userId === userId ? state.bundles : [],
    isValid: false,
    isLoading: true,
    error: null,
  });

  const promise = listSavedBundles()
    .then((bundles) => {
      if (requestGeneration !== generation || useAuthStore.getState().session?.userId !== userId) {
        return;
      }

      useSavedBundlesStore.setState({ bundles, isValid: true, isLoading: false, error: null });
    })
    .catch((error: unknown) => {
      if (requestGeneration !== generation) {
        return;
      }

      useSavedBundlesStore.setState({
        isLoading: false,
        error: error instanceof Error ? error.message : 'Unable to load your library.',
      });
    })
    .finally(() => {
      if (pendingRequest?.promise === promise) {
        pendingRequest = null;
      }
    });

  pendingRequest = { userId, promise };
  return promise;
}
