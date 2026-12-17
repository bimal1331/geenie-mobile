import { create } from 'zustand';

import { useAuthStore } from '@/features/auth/store/auth-store';
import { getBundleDetail as fetchBundleDetail } from '@/features/bundles/services/bundle-service';
import type { BundleDetail } from '@/features/bundles/types';
import type { BundlePlaybackSelection } from '@/features/player/config';

type BundleEntry = {
  bundle: BundleDetail | null;
  isLoading: boolean;
  error: string | null;
};

type BundleDetailStore = {
  entries: Record<string, BundleEntry>;
};

export const useBundleDetailStore = create<BundleDetailStore>(() => ({ entries: {} }));

let cacheGeneration = 0;
let currentUserId = useAuthStore.getState().session?.userId ?? null;
const pendingRequests = new Map<string, Promise<BundleDetail>>();
const savedOverrides = new Map<string, { isSaved: boolean; revision: number }>();
let savedRevision = 0;

export function bundleDetailKey(
  slug: string,
  selection: BundlePlaybackSelection,
  userId: string | null,
) {
  return JSON.stringify([
    userId,
    slug,
    selection.languageCode,
    selection.variantKey,
    selection.providerVoiceId,
  ]);
}

export function clearBundleDetails() {
  cacheGeneration += 1;
  pendingRequests.clear();
  savedOverrides.clear();
  useBundleDetailStore.setState({ entries: {} });
}

// Never retain one account's entitlement or saved-library state for another.
useAuthStore.subscribe((auth) => {
  if (auth.status !== 'ready') {
    return;
  }

  const userId = auth.session?.userId ?? null;
  if (userId !== currentUserId) {
    currentUserId = userId;
    clearBundleDetails();
  }
});

export function loadBundleDetail(
  slug: string,
  selection: BundlePlaybackSelection,
  options: { refresh?: boolean } = {},
): Promise<BundleDetail> {
  const userId = useAuthStore.getState().session?.userId ?? null;
  const key = bundleDetailKey(slug, selection, userId);
  const entry = useBundleDetailStore.getState().entries[key];

  if (!options.refresh && entry?.bundle) {
    return Promise.resolve(entry.bundle);
  }

  const pending = pendingRequests.get(key);
  if (pending) {
    return pending;
  }

  const generation = cacheGeneration;
  const requestSavedRevision = savedRevision;
  useBundleDetailStore.setState((state) => ({
    entries: {
      ...state.entries,
      [key]: { bundle: entry?.bundle ?? null, isLoading: true, error: null },
    },
  }));

  const request = fetchBundleDetail(slug, selection)
    .then((bundle) => {
      if (generation !== cacheGeneration || userId !== (useAuthStore.getState().session?.userId ?? null)) {
        throw new Error('Your account changed. Please try again.');
      }

      const saved = savedOverrides.get(JSON.stringify([userId, slug]));
      const updatedBundle = saved && saved.revision > requestSavedRevision
        ? { ...bundle, isSaved: saved.isSaved }
        : bundle;

      useBundleDetailStore.setState((state) => ({
        entries: { ...state.entries, [key]: { bundle: updatedBundle, isLoading: false, error: null } },
      }));
      return updatedBundle;
    })
    .catch((error: unknown) => {
      if (generation === cacheGeneration) {
        useBundleDetailStore.setState((state) => ({
          entries: {
            ...state.entries,
            [key]: {
              bundle: state.entries[key]?.bundle ?? null,
              isLoading: false,
              error: error instanceof Error ? error.message : 'Unable to load bundle.',
            },
          },
        }));
      }
      throw error;
    })
    .finally(() => {
      if (pendingRequests.get(key) === request) {
        pendingRequests.delete(key);
      }
    });

  pendingRequests.set(key, request);
  return request;
}

export function updateCachedBundleSaved(slug: string, isSaved: boolean) {
  const userId = useAuthStore.getState().session?.userId ?? null;

  if (!userId) {
    return;
  }

  // A request already in flight may contain the previous saved status.
  savedOverrides.set(JSON.stringify([userId, slug]), { isSaved, revision: ++savedRevision });
  useBundleDetailStore.setState((state) => {
    const entries = { ...state.entries };

    for (const [key, entry] of Object.entries(entries)) {
      const [entryUserId] = JSON.parse(key) as [string | null];
      if (entryUserId === userId && entry.bundle?.slug === slug) {
        entries[key] = { ...entry, isLoading: false, bundle: { ...entry.bundle, isSaved } };
      }
    }

    return { entries };
  });
}
