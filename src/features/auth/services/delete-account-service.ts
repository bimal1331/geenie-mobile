import { useAuthStore } from '@/features/auth/store/auth-store';
import { clearContinueListeningProgress } from '@/features/player/services/continue-listening-service';
import { usePlayerStore } from '@/features/player/store/player-store';
import { clearPracticeReminders } from '@/features/practice/services/practice-reminders';
import { DEFAULT_PLAYBACK_SETTINGS } from '@/features/settings/config';
import { useSettingsStore } from '@/features/settings/store/settings-store';
import { apiDelete, apiGet } from '@/services/api/client';
import { getSupabaseClient } from '@/services/supabase/client';

type DeleteAccountResponse = {
  hasAppleIdentity: boolean;
  appleRevoked: boolean;
};

export async function getAccountDeletionInfo() {
  return apiGet<{ hasAppleIdentity: boolean }>('/api/mobile/account', { auth: 'required' });
}

export async function deleteAccount(options: {
  appleAuthorizationCode?: string;
  continueWithoutAppleRevocation?: boolean;
}) {
  const result = await apiDelete<DeleteAccountResponse>('/api/mobile/account', {
    auth: 'required',
    body: JSON.stringify(options),
  });

  // The server has deleted the account. Clear the session locally even though
  // the remote Auth user and its refresh tokens no longer exist.
  const supabase = getSupabaseClient();
  let signOutFailed = false;

  try {
    const { error } = await supabase.auth.signOut({ scope: 'local' });
    signOutFailed = Boolean(error);
  } catch {
    signOutFailed = true;
  }

  useAuthStore.getState().setSession(null, null);
  usePlayerStore.getState().clearPlayer();
  usePlayerStore.getState().clearMusicTrack();
  useSettingsStore.getState().replaceSettings(DEFAULT_PLAYBACK_SETTINGS);

  const cleanup = await Promise.allSettled([
    clearContinueListeningProgress(),
    clearPracticeReminders(),
  ]);

  return {
    ...result,
    localCleanupFailed: signOutFailed || cleanup.some((item) => item.status === 'rejected'),
  };
}
