import { useEffect, useState } from 'react';

import { useAuthStore } from '@/features/auth/store/auth-store';
import { getBundleDetail } from '@/features/bundles/services/bundle-service';
import { takeBundleForPlayer } from '@/features/bundles/services/player-bundle-handoff';
import { BundleDetail } from '@/features/bundles/types';
import { usePlaybackSettings } from '@/features/settings/hooks/use-playback-settings';

type UseBundleDetailState = {
  bundle: BundleDetail | null;
  isLoading: boolean;
  error: string | null;
};

export function useBundleDetail(slug: string | null, reusePlayerHandoff = false) {
  const { selectedVoice } = usePlaybackSettings();
  const authStatus = useAuthStore((state) => state.status);
  const session = useAuthStore((state) => state.session);
  const [state, setState] = useState<UseBundleDetailState>({
    bundle: null,
    isLoading: true,
    error: null,
  });

  useEffect(() => {
    let isMounted = true;

    async function loadBundle() {
      if (!slug) {
        setState({
          bundle: null,
          isLoading: false,
          error: 'Bundle slug is missing.',
        });
        return;
      }

      try {
        const selection = {
          languageCode: selectedVoice.languageCode,
          variantKey: selectedVoice.variantKey,
          providerVoiceId: selectedVoice.providerVoiceId,
        };
        const bundle = (reusePlayerHandoff && takeBundleForPlayer(slug, selection))
          || await getBundleDetail(slug, selection);

        if (!isMounted) {
          return;
        }

        setState({
          bundle,
          isLoading: false,
          error: null,
        });
      } catch (error) {
        if (!isMounted) {
          return;
        }

        if (__DEV__) {
          console.error('[useBundleDetail] Unable to load bundle detail', {
            slug,
            error,
          });
        }

        setState({
          bundle: null,
          isLoading: false,
          error: error instanceof Error ? error.message : 'Unable to load bundle.',
        });
      }
    }

    void loadBundle();

    return () => {
      isMounted = false;
    };
  }, [
    authStatus,
    selectedVoice.languageCode,
    selectedVoice.providerVoiceId,
    selectedVoice.variantKey,
    session?.userId,
    slug,
    reusePlayerHandoff,
  ]);

  return state;
}
