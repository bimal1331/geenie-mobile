import { useCallback, useEffect, useMemo } from 'react';

import { useAuthStore } from '@/features/auth/store/auth-store';
import {
  bundleDetailKey,
  loadBundleDetail,
  useBundleDetailStore,
} from '@/features/bundles/store/bundle-detail-store';
import { usePlaybackSettings } from '@/features/settings/hooks/use-playback-settings';

export function useBundleDetail(slug: string | null) {
  const { selectedVoice } = usePlaybackSettings();
  const authStatus = useAuthStore((state) => state.status);
  const userId = useAuthStore((state) => state.session?.userId ?? null);
  const selection = useMemo(() => ({
    languageCode: selectedVoice.languageCode,
    variantKey: selectedVoice.variantKey,
    providerVoiceId: selectedVoice.providerVoiceId,
  }), [selectedVoice.languageCode, selectedVoice.variantKey, selectedVoice.providerVoiceId]);
  const key = slug ? bundleDetailKey(slug, selection, userId) : null;
  const entry = useBundleDetailStore((state) => key ? state.entries[key] : undefined);

  useEffect(() => {
    if (!slug || authStatus !== 'ready') {
      return;
    }

    void loadBundleDetail(slug, selection).catch((error) => {
      if (__DEV__) {
        console.error('[useBundleDetail] Unable to load bundle detail', { slug, error });
      }
    });
  }, [authStatus, userId, slug, selection]);

  const refresh = useCallback(() => {
    if (!slug) {
      return Promise.reject(new Error('Bundle slug is missing.'));
    }

    return loadBundleDetail(slug, selection, { refresh: true });
  }, [slug, selection]);

  return {
    bundle: authStatus === 'ready' ? entry?.bundle ?? null : null,
    isLoading: Boolean(slug) && (authStatus !== 'ready' || !entry || entry.isLoading),
    error: slug ? entry?.error ?? null : 'Bundle slug is missing.',
    refresh,
  };
}
