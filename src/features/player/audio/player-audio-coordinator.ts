import { setAudioModeAsync, type AudioStatus } from 'expo-audio';

import { getBundleAudioBatch } from '@/features/bundles/services/bundle-service';
import { getMusicAudioUrl } from '@/features/music/services/music-service';

import { BackgroundMusicEngine } from '@/features/player/audio/engines/background-music-engine';
import { VoiceTrackEngine } from '@/features/player/audio/engines/voice-track-engine';
import { createQueueSignature } from '@/features/player/audio/helpers';
import type {
  MusicSelectionSnapshot,
  PlayerAudioSettingsSnapshot,
  PlayerSessionSnapshot,
} from '@/features/player/audio/types';
import { clearContinueListeningProgress } from '@/features/player/services/continue-listening-service';
import { recordBundlePlay } from '@/features/player/services/bundle-play-service';
import { usePlayerStore } from '@/features/player/store/player-store';

/**
 * Coordinates the full spoken-affirmation session.
 *
 * Design choice:
 * We intentionally drive bundle playback from JavaScript using a single voice
 * player rather than a native playlist object. Geenie needs reliable control
 * over custom gaps, visible progress, and background music continuity, and
 * those rules are easier to reason about when the app advances one
 * affirmation at a time.
 */
export class PlayerAudioCoordinator {
  private readonly voiceEngine = new VoiceTrackEngine();
  private readonly musicEngine = new BackgroundMusicEngine();
  private initialized = false;
  private session: PlayerSessionSnapshot | null = null;
  private currentSessionKey: string | null = null;
  private loadedTrackKey: string | null = null;
  private settings: PlayerAudioSettingsSnapshot = {
    affirmationGapMs: 0,
    bundleRepeatDurationMinutes: 0,
    voiceVolume: 1,
    musicVolume: 0.5,
  };
  private sessionRepeatDurationMinutes: number | null = 0;
  private repeatUntil: number | null = null;
  private gapTimeout: ReturnType<typeof setTimeout> | null = null;
  private pendingAdvanceIndex: number | null = null;
  private hasCompletedBundle = false;
  private sawDidJustFinish = false;
  private loadRequestId = 0;
  private loadingTrackKey: string | null = null;
  private audioUrls = new Map<string, { url: string; expiresAt: number }>();
  private trackedSessionRevision: number | null = null;
  private selectedMusicId: string | null = null;
  private musicUrlExpiresAt = 0;
  private musicRequestId = 0;
  private musicRequestPending = false;

  initialize() {
    if (this.initialized) {
      return;
    }

    this.initialized = true;

    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    });

    this.voiceEngine.subscribe((status) => {
      void this.handleVoiceStatusChange(status);
    });
  }

  dispose() {
    this.loadRequestId += 1;
    this.loadingTrackKey = null;
    this.audioUrls.clear();
    this.musicRequestId += 1;
    this.musicRequestPending = false;
    this.selectedMusicId = null;
    this.musicUrlExpiresAt = 0;
    this.clearAffirmationGap();
    this.voiceEngine.destroy();
    this.musicEngine.destroy();
    this.initialized = false;
    this.session = null;
    this.currentSessionKey = null;
    this.loadedTrackKey = null;
    this.pendingAdvanceIndex = null;
    this.hasCompletedBundle = false;
    this.sawDidJustFinish = false;
    this.sessionRepeatDurationMinutes = 0;
    this.repeatUntil = null;
    this.trackedSessionRevision = null;
  }

  syncSession(session: PlayerSessionSnapshot) {
    this.session = session;
    const nextSessionKey = `${session.sessionRevision}:${createQueueSignature(session.queue)}`;

    if (session.queue.length === 0) {
      this.loadRequestId += 1;
      this.loadingTrackKey = null;
      this.audioUrls.clear();
      this.currentSessionKey = null;
      this.loadedTrackKey = null;
      this.pendingAdvanceIndex = null;
      this.hasCompletedBundle = false;
      this.sessionRepeatDurationMinutes = 0;
      this.repeatUntil = null;
      this.clearAffirmationGap();
      void this.voiceEngine.clearTrack();
      return;
    }

    const isNewSession = nextSessionKey !== this.currentSessionKey;

    if (isNewSession) {
      this.audioUrls.clear();
      this.currentSessionKey = nextSessionKey;
      this.loadedTrackKey = null;
      this.pendingAdvanceIndex = null;
      this.hasCompletedBundle = false;
      this.sawDidJustFinish = false;
      this.startBundleRepeatWindow();
      this.clearAffirmationGap();
      void this.loadTrackAtIndex(session.currentIndex, {
        forceReload: true,
      });
      return;
    }

    const currentItem = session.queue[session.currentIndex] ?? null;
    const desiredTrackKey =
      currentItem && (currentItem.audioAssetId || currentItem.audioUrl)
        ? `${currentItem.affirmationId}:${currentItem.audioAssetId || currentItem.audioUrl}`
        : null;

    if (desiredTrackKey && desiredTrackKey !== this.loadedTrackKey) {
      void this.loadTrackAtIndex(session.currentIndex, {
        forceReload: true,
      });
      return;
    }

    // External playback state changes are rare because transport actions come
    // through the coordinator, but we still keep the engine aligned here.
    if (!session.isPlaying) {
      this.voiceEngine.pause();
      return;
    }

    if (this.pendingAdvanceIndex === null && !usePlayerStore.getState().isInAffirmationGap) {
      void this.voiceEngine.play();
    }
  }

  syncSettings(settings: PlayerAudioSettingsSnapshot) {
    this.settings = settings;
    this.voiceEngine.setVolume(settings.voiceVolume);
    this.musicEngine.setVolume(settings.musicVolume);
  }

  syncMusicSelection(selection: MusicSelectionSnapshot) {
    const track = selection.selectedTrack;

    if (!track) {
      this.musicRequestId += 1;
      this.selectedMusicId = null;
      this.musicUrlExpiresAt = 0;
      this.musicRequestPending = false;
      this.musicEngine.setTrack(null);
      return;
    }

    const isDifferentTrack = this.selectedMusicId !== track.id;
    const needsFreshUrl = !this.musicRequestPending && Date.now() >= this.musicUrlExpiresAt;

    if (isDifferentTrack || needsFreshUrl) {
      if (this.selectedMusicId !== track.id) {
        this.musicEngine.setTrack(null);
      }

      this.selectedMusicId = track.id;
      const requestId = ++this.musicRequestId;
      this.musicRequestPending = true;

      void getMusicAudioUrl(track.id).then((url) => {
        if (requestId !== this.musicRequestId) {
          return;
        }

        this.musicUrlExpiresAt = Date.now() + 55 * 60 * 1000;
        this.musicRequestPending = false;
        this.musicEngine.setTrack(url);

        const player = usePlayerStore.getState();
        if (
          player.selectedMusicTrack?.id === track.id &&
          (player.isPlaying || player.isInAffirmationGap)
        ) {
          void this.musicEngine.play();
        }
      }).catch((error) => {
        if (requestId === this.musicRequestId) {
          this.musicRequestPending = false;
        }
        if (__DEV__) {
          console.error('[PlayerAudioCoordinator] Unable to load music', error);
        }
      });
      return;
    }

    if (selection.shouldKeepPlaying) {
      void this.musicEngine.play();
      return;
    }

    this.musicEngine.pause();
  }

  togglePlayback() {
    const store = usePlayerStore.getState();

    if (store.queue.length === 0) {
      return;
    }

    if (store.isPlaying) {
      this.clearAffirmationGap();
      store.setGapActive(false);
      store.syncPlaybackSnapshot({ isPlaying: false });
      this.voiceEngine.pause();
      this.musicEngine.pause();
      return;
    }

    if (this.hasCompletedBundle) {
      this.hasCompletedBundle = false;
      this.clearAffirmationGap();
      this.startBundleRepeatWindow();
      void this.advanceToIndex(0, true);
      void this.musicEngine.play();
      return;
    }

    store.syncPlaybackSnapshot({ isPlaying: true, playbackError: null });

    if (this.pendingAdvanceIndex !== null) {
      this.scheduleAdvanceAfterGap(this.pendingAdvanceIndex);
      return;
    }

    void this.voiceEngine.play();
    void this.musicEngine.play();
  }

  goToNext() {
    const store = usePlayerStore.getState();
    const nextIndex = Math.min(store.currentIndex + 1, Math.max(store.queue.length - 1, 0));

    if (nextIndex === store.currentIndex) {
      return;
    }

    this.pendingAdvanceIndex = null;
    this.hasCompletedBundle = false;
    this.clearAffirmationGap();
    store.setGapActive(false);
    void this.advanceToIndex(nextIndex, true);
  }

  goToPrevious() {
    const store = usePlayerStore.getState();
    const previousIndex = Math.max(store.currentIndex - 1, 0);

    if (previousIndex === store.currentIndex) {
      return;
    }

    this.pendingAdvanceIndex = null;
    this.hasCompletedBundle = false;
    this.clearAffirmationGap();
    store.setGapActive(false);
    void this.advanceToIndex(previousIndex, true);
  }

  restartBundle() {
    const store = usePlayerStore.getState();

    if (store.queue.length === 0) {
      return;
    }

    this.pendingAdvanceIndex = null;
    this.hasCompletedBundle = false;
    this.clearAffirmationGap();
    this.startBundleRepeatWindow();
    store.setGapActive(false);
    void this.advanceToIndex(0, true);
  }

  private async handleVoiceStatusChange(status: AudioStatus) {
    const store = usePlayerStore.getState();
    const activeBundleId = store.activeBundleId;
    const effectiveIsPlaying =
      store.isInAffirmationGap || status.playing || store.isPlaying;

    const shouldRecordBundlePlay =
      status.playing &&
      activeBundleId &&
      this.trackedSessionRevision !== store.sessionRevision;

    if (shouldRecordBundlePlay) {
      this.trackedSessionRevision = store.sessionRevision;

      // This is intentionally a best-effort user-history event. Guests do not
      // have server history, and playback must never be blocked by its request.
      void recordBundlePlay(activeBundleId).catch(() => undefined);
    }

    store.syncPlaybackSnapshot({
      isPlaying: effectiveIsPlaying,
      playbackError: status.error ?? null,
    });

    if (status.error) {
      store.setGapActive(false);
      this.clearAffirmationGap();
      this.pendingAdvanceIndex = null;
      this.musicEngine.pause();
      return;
    }

    const didJustFinishNow = status.didJustFinish && !this.sawDidJustFinish;
    this.sawDidJustFinish = status.didJustFinish;

    if (!didJustFinishNow) {
      return;
    }

    await this.handleTrackFinished();
  }

  private async handleTrackFinished() {
    const store = usePlayerStore.getState();
    const queue = this.session?.queue ?? store.queue;

    if (queue.length === 0) {
      store.syncPlaybackSnapshot({ isPlaying: false });
      this.musicEngine.pause();
      return;
    }

    const currentIndex = Math.min(store.currentIndex, queue.length - 1);
    const hasNextTrack = currentIndex < queue.length - 1;
    const shouldLoopCurrentBundle =
      Boolean(store.activeBundleSlug) && this.shouldRepeatCurrentBundle();

    if (!hasNextTrack && !shouldLoopCurrentBundle) {
      store.setGapActive(false);
      store.syncPlaybackSnapshot({ isPlaying: false });
      this.pendingAdvanceIndex = null;
      this.hasCompletedBundle = true;
      this.musicEngine.pause();
      void clearContinueListeningProgress();
      return;
    }

    const nextIndex = hasNextTrack ? currentIndex + 1 : 0;
    this.pendingAdvanceIndex = nextIndex;
    this.scheduleAdvanceAfterGap(nextIndex);
  }

  private scheduleAdvanceAfterGap(nextIndex: number) {
    const store = usePlayerStore.getState();

    this.clearAffirmationGap();

    if (!store.isPlaying) {
      return;
    }

    if (this.settings.affirmationGapMs <= 0) {
      void this.advanceToIndex(nextIndex, true);
      return;
    }

    store.setGapActive(true);
    store.syncPlaybackSnapshot({ isPlaying: true });

    this.gapTimeout = setTimeout(() => {
      this.gapTimeout = null;

      if (!usePlayerStore.getState().isPlaying) {
        return;
      }

      void this.advanceToIndex(nextIndex, true);
    }, this.settings.affirmationGapMs);
  }

  private async advanceToIndex(index: number, shouldAutoPlay: boolean) {
    const store = usePlayerStore.getState();

    this.pendingAdvanceIndex = null;
    this.hasCompletedBundle = false;
    this.sawDidJustFinish = false;
    store.setGapActive(false);
    store.syncPlaybackSnapshot({
      currentIndex: index,
      isPlaying: shouldAutoPlay,
      playbackError: null,
    });

    await this.loadTrackAtIndex(index, {
      forceReload: true,
    });
  }

  private async loadTrackAtIndex(
    index: number,
    options: {
      forceReload: boolean;
    },
  ) {
    const session = this.session;

    if (!session) {
      return;
    }

    const item = session.queue[index] ?? null;

    if (!item || (!item.audioAssetId && !item.audioUrl)) {
      usePlayerStore.getState().syncPlaybackSnapshot({
        isPlaying: false,
        playbackError: 'Audio is not available for this affirmation.',
      });
      return;
    }

    const nextTrackKey = `${item.affirmationId}:${item.audioAssetId || item.audioUrl}`;
    const loadingKey = `${session.sessionRevision}:${index}:${nextTrackKey}`;

    if (this.loadingTrackKey === loadingKey) {
      return;
    }

    const requestId = ++this.loadRequestId;
    this.loadingTrackKey = loadingKey;

    try {
      let playbackItem = item;

      if (session.activeBundleSlug && item.audioAssetId) {
        let cached = this.audioUrls.get(item.audioAssetId);

        if (!cached || cached.expiresAt <= Date.now()) {
          const assetIds = [...new Set(
            session.queue.slice(index, index + 10)
              .map((entry) => entry.audioAssetId)
              .filter((id): id is string => Boolean(id))
              .filter((id) => {
                const existing = this.audioUrls.get(id);
                return !existing || existing.expiresAt <= Date.now();
              }),
          )];
          const requestedAt = Date.now();
          const batch = await getBundleAudioBatch(session.activeBundleSlug, assetIds);

          if (requestId !== this.loadRequestId) {
            return;
          }

          const expiresAt = requestedAt + Math.max(0, batch.expiresIn - 60) * 1000;
          for (const entry of batch.urls) {
            this.audioUrls.set(entry.assetId, { url: entry.audioUrl, expiresAt });
          }

          cached = this.audioUrls.get(item.audioAssetId);
        }

        if (!cached || cached.expiresAt <= Date.now()) {
          throw new Error('Audio URL is unavailable.');
        }

        playbackItem = { ...item, audioUrl: cached.url };
      }

      await this.voiceEngine.loadTrack(
        playbackItem,
        {
          bundleTitle: session.bundleTitle,
          bundleCoverImageUrl: session.bundleCoverImageUrl,
        },
        {
          forceReload: options.forceReload || this.loadedTrackKey !== nextTrackKey,
        },
      );

      if (requestId !== this.loadRequestId) {
        return;
      }

      this.loadedTrackKey = nextTrackKey;

      const player = usePlayerStore.getState();

      if (
        player.sessionRevision === session.sessionRevision &&
        player.currentIndex === index &&
        player.isPlaying
      ) {
        await this.voiceEngine.play();
        return;
      }

      this.voiceEngine.pause();
    } catch {
      if (requestId === this.loadRequestId) {
        usePlayerStore.getState().syncPlaybackSnapshot({
          isPlaying: false,
          playbackError: 'Unable to load audio. Please try again.',
        });
      }
    } finally {
      if (requestId === this.loadRequestId) {
        this.loadingTrackKey = null;
      }
    }
  }

  private clearAffirmationGap() {
    if (!this.gapTimeout) {
      return;
    }

    clearTimeout(this.gapTimeout);
    this.gapTimeout = null;
  }

  private startBundleRepeatWindow() {
    this.sessionRepeatDurationMinutes = this.settings.bundleRepeatDurationMinutes;
    this.repeatUntil =
      typeof this.sessionRepeatDurationMinutes === 'number' &&
      this.sessionRepeatDurationMinutes > 0
        ? Date.now() + this.sessionRepeatDurationMinutes * 60 * 1000
        : null;
  }

  private shouldRepeatCurrentBundle() {
    if (this.sessionRepeatDurationMinutes === null) {
      return true;
    }

    if (this.sessionRepeatDurationMinutes <= 0) {
      return false;
    }

    return this.repeatUntil !== null && Date.now() < this.repeatUntil;
  }
}

let playerAudioCoordinator: PlayerAudioCoordinator | null = null;

export function getPlayerAudioCoordinator() {
  if (!playerAudioCoordinator) {
    playerAudioCoordinator = new PlayerAudioCoordinator();
  }

  return playerAudioCoordinator;
}

export function disposePlayerAudioCoordinator() {
  if (!playerAudioCoordinator) {
    return;
  }

  playerAudioCoordinator.dispose();
  playerAudioCoordinator = null;
}
