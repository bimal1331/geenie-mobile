import { create } from 'zustand';

import { listPracticeSlots } from '@/features/practice/services/practice-service';
import type { PracticeSlot } from '@/features/practice/types';

type PracticeSlotsState = {
  userId: string | null;
  practiceSlots: PracticeSlot[];
  isLoaded: boolean;
  isLoading: boolean;
  error: string | null;
};

const initialState: PracticeSlotsState = {
  userId: null,
  practiceSlots: [],
  isLoaded: false,
  isLoading: false,
  error: null,
};

export const usePracticeSlotsStore = create<PracticeSlotsState>(() => initialState);

let requestVersion = 0;
let pendingRequest: { userId: string; promise: Promise<PracticeSlot[]> } | null = null;

export function clearPracticeSlots() {
  requestVersion += 1;
  pendingRequest = null;
  usePracticeSlotsStore.setState(initialState);
}

export function loadPracticeSlots(userId: string, force = false): Promise<PracticeSlot[]> {
  const state = usePracticeSlotsStore.getState();

  if (state.userId === userId && !force && state.isLoaded) {
    return Promise.resolve(state.practiceSlots);
  }

  if (pendingRequest?.userId === userId && !force) {
    return pendingRequest.promise;
  }

  const version = ++requestVersion;
  const previousSlots = state.userId === userId ? state.practiceSlots : [];

  usePracticeSlotsStore.setState({
    userId,
    practiceSlots: previousSlots,
    isLoaded: state.userId === userId && state.isLoaded,
    isLoading: true,
    error: null,
  });

  const promise = listPracticeSlots().then((practiceSlots) => {
    if (version === requestVersion) {
      usePracticeSlotsStore.setState({ practiceSlots, isLoaded: true, isLoading: false, error: null });
    }

    return practiceSlots;
  }).catch((error: unknown) => {
    if (version === requestVersion) {
      usePracticeSlotsStore.setState({
        isLoading: false,
        error: error instanceof Error ? error.message : 'Unable to load your practice.',
      });
    }

    throw error;
  }).finally(() => {
    if (version === requestVersion) {
      pendingRequest = null;
    }
  });

  pendingRequest = { userId, promise };
  return promise;
}
