import { apiPost } from '@/services/api/client';
import { useAuthStore } from '@/features/auth/store/auth-store';
import { invalidateWeeklyListeningHistory } from '@/features/listening/store/weekly-listening-history-store';

function localDate(value: Date) {
  const offset = value.getTimezoneOffset() * 60_000;

  return new Date(value.getTime() - offset).toISOString().slice(0, 10);
}

export async function recordBundlePlay(bundleId: string) {
  const playedAt = new Date();
  const userId = useAuthStore.getState().session?.userId;

  await apiPost('/api/mobile/bundle-plays', {
    auth: 'required',
    body: JSON.stringify({
      bundleId,
      playedAt: playedAt.toISOString(),
      localDate: localDate(playedAt),
    }),
  });

  if (userId && useAuthStore.getState().session?.userId === userId) {
    invalidateWeeklyListeningHistory(userId);
  }
}
