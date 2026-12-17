import { useAuthStore } from '@/features/auth/store/auth-store';
import type { BundleDetail } from '@/features/bundles/types';
import type { BundlePlaybackSelection } from '@/features/player/config';

const HANDOFF_LIFETIME_MS = 10_000;

type BundleHandoff = {
  bundle: BundleDetail;
  selection: BundlePlaybackSelection;
  userId: string | null;
  expiresAt: number;
};

let handoff: BundleHandoff | null = null;

export function rememberBundleForPlayer(bundle: BundleDetail, selection: BundlePlaybackSelection) {
  const auth = useAuthStore.getState();

  if (auth.status !== 'ready') {
    handoff = null;
    return;
  }

  handoff = {
    bundle,
    selection: { ...selection },
    userId: auth.session?.userId ?? null,
    expiresAt: Date.now() + HANDOFF_LIFETIME_MS,
  };
}

export function takeBundleForPlayer(slug: string, selection: BundlePlaybackSelection) {
  const saved = handoff;
  const auth = useAuthStore.getState();

  if (
    !saved ||
    auth.status !== 'ready' ||
    saved.expiresAt <= Date.now() ||
    saved.userId !== (auth.session?.userId ?? null) ||
    saved.bundle.slug !== slug ||
    saved.selection.languageCode !== selection.languageCode ||
    saved.selection.variantKey !== selection.variantKey ||
    saved.selection.providerVoiceId !== selection.providerVoiceId
  ) {
    handoff = null;
    return null;
  }

  return saved.bundle;
}
