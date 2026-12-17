import type { PlayerQueueItem } from '@/features/player/store/player-store';
import type { BundleDetailItem } from '@/features/bundles/types';

export function matchesPlayableQueue(queue: PlayerQueueItem[], items: BundleDetailItem[]) {
  const playableItems = items.filter((item) => Boolean(item.audioAssetId || item.audioUrl));

  if (queue.length !== playableItems.length) {
    return false;
  }

  return queue.every((item, index) => {
    const bundleItem = playableItems[index];

    if (!bundleItem || item.affirmationId !== bundleItem.affirmationId) {
      return false;
    }

    if (item.audioAssetId && bundleItem.audioAssetId) {
      return item.audioAssetId === bundleItem.audioAssetId;
    }

    return item.audioUrl === bundleItem.audioUrl;
  });
}

export function createQueueSignature(queue: PlayerQueueItem[]) {
  return JSON.stringify(
    queue.map((item) => ({
      affirmationId: item.affirmationId,
      orderIndex: item.orderIndex,
      audioUrl: item.audioUrl,
    })),
  );
}
