import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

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
  hasGoogleIdentity: boolean;
  googleRevoked: boolean;
};

export async function getAccountDeletionInfo() {
  return apiGet<{
    hasAppleIdentity: boolean;
    hasGoogleIdentity: boolean;
    googleClientId: string | null;
    googleRedirectUri: string | null;
  }>('/api/mobile/account', { auth: 'required' });
}

export async function authorizeGoogleForDeletion(clientId: string, redirectUri: string) {
  const scheme = Constants.expoConfig?.scheme;

  if (scheme !== 'geeniemobile' && scheme !== 'geeniemobile-staging') {
    throw new Error('Google disconnection is not configured for this app.');
  }

  function generateRandomHex(byteLength: number) {
    const randomBytes = crypto.getRandomValues(new Uint8Array(byteLength));
    const hexBytes = Array.from(randomBytes, (byte) => byte.toString(16).padStart(2, '0'));

    return hexBytes.join('');
  }

  // The verifier binds the authorization code to this deletion attempt.
  const verifier = generateRandomHex(32);
  const verifierBytes = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', verifierBytes);
  const digestBytes = new Uint8Array(digest);
  const digestString = Array.from(digestBytes, (byte) => String.fromCharCode(byte)).join('');
  const challenge = btoa(digestString)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  // State identifies the app environment and guards against unexpected callbacks.
  const environment = scheme === 'geeniemobile-staging' ? 'staging' : 'local';
  const state = `${environment}.${generateRandomHex(32)}`;
  const callback = Linking.createURL('google-deletion', { scheme });

  const parameters = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
    prompt: 'select_account',
  });

  const authorizationUrl = `https://accounts.google.com/o/oauth2/v2/auth?${parameters}`;
  const result = await WebBrowser.openAuthSessionAsync(
    authorizationUrl,
    callback,
  );

  if (result.type === 'cancel' || result.type === 'dismiss') {
    return null;
  }

  if (result.type !== 'success' || result.url.split(/[?#]/, 1)[0] !== callback) {
    throw new Error('Google returned an invalid response.');
  }
  const params = Linking.parse(result.url).queryParams;

  if (params?.state !== state || typeof params.code !== 'string' || !params.code) {
    throw new Error('Google authorization could not be completed.');
  }

  return {
    googleAuthorizationCode: params.code,
    googleCodeVerifier: verifier,
  };
}

export async function deleteAccount(options: {
  appleAuthorizationCode?: string;
  continueWithoutAppleRevocation?: boolean;
  googleAuthorizationCode?: string;
  googleCodeVerifier?: string;
  continueWithoutGoogleRevocation?: boolean;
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
