import type { AuthChangeEvent, Session, Subscription, User } from '@supabase/supabase-js';
import * as AppleAuthentication from 'expo-apple-authentication';
import Constants from 'expo-constants';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import type { AppAuthSession, AppUserProfile, AuthErrorCode } from '@/features/auth/types';
import { getSupabaseClient } from '@/services/supabase/client';

type UserProfileRow = {
  id: string;
  email: string | null;
  display_name: string | null;
  avatar_url: string | null;
  status: string;
};

export type AppAuthChangeEvent =
  | 'INITIAL_SESSION'
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'PASSWORD_RECOVERY'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED';

export class AppAuthError extends Error {
  code: AuthErrorCode;

  constructor(code: AuthErrorCode, message: string) {
    super(message);
    this.name = 'AppAuthError';
    this.code = code;
  }
}

function mapAppSession(user: User): AppAuthSession {
  return {
    userId: user.id,
    email: user.email ?? null,
    displayName:
      (typeof user.user_metadata?.display_name === 'string' && user.user_metadata.display_name) ||
      (typeof user.user_metadata?.full_name === 'string' && user.user_metadata.full_name) ||
      (typeof user.user_metadata?.name === 'string' && user.user_metadata.name) ||
      null,
    avatarUrl:
      (typeof user.user_metadata?.avatar_url === 'string' && user.user_metadata.avatar_url) ||
      (typeof user.user_metadata?.picture === 'string' && user.user_metadata.picture) ||
      null,
    provider:
      typeof user.app_metadata?.provider === 'string' ? user.app_metadata.provider : null,
  };
}

function mapFallbackProfile(session: AppAuthSession): AppUserProfile {
  return {
    id: session.userId,
    email: session.email,
    displayName: session.displayName,
    avatarUrl: session.avatarUrl,
    status: 'active',
  };
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function normalizeCode(token: string) {
  return token.trim();
}

function getAppleFullName(credential: AppleAuthentication.AppleAuthenticationCredential) {
  return [credential.fullName?.givenName, credential.fullName?.middleName, credential.fullName?.familyName]
    .filter((name): name is string => Boolean(name?.trim()))
    .join(' ');
}

function resolveMessage(
  error: unknown,
  fallbackCode: AuthErrorCode,
  fallbackMessage: string,
): AppAuthError {
  const providerMessage =
    error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();

  if (providerMessage.includes('rate limit')) {
    return new AppAuthError(
      'rate_limited',
      'Too many attempts. Please wait a little and try again.',
    );
  }

  if (providerMessage.includes('verification code') || providerMessage.includes('token')) {
    return new AppAuthError('invalid_code', 'The sign-in code is invalid or expired.');
  }

  if (providerMessage.includes('email')) {
    return new AppAuthError('invalid_email', 'Please enter a valid email address.');
  }

  return new AppAuthError(fallbackCode, fallbackMessage);
}

export async function sendEmailOtp(email: string) {
  const supabase = getSupabaseClient();
  const normalizedEmail = normalizeEmail(email);

  if (!normalizedEmail) {
    throw new AppAuthError('invalid_email', 'Email is required.');
  }

  const { error } = await supabase.auth.signInWithOtp({
    email: normalizedEmail,
    options: {
      shouldCreateUser: true,
    },
  });

  if (error) {
    throw resolveMessage(error, 'sign_in_failed', 'Unable to send a sign-in code right now.');
  }
}

export async function verifyEmailOtp(email: string, token: string) {
  const supabase = getSupabaseClient();
  const normalizedEmail = normalizeEmail(email);
  const normalizedToken = normalizeCode(token);

  if (!normalizedEmail) {
    throw new AppAuthError('invalid_email', 'Email is required.');
  }

  if (!normalizedToken) {
    throw new AppAuthError('invalid_code', 'Verification code is required.');
  }

  const { error } = await supabase.auth.verifyOtp({
    email: normalizedEmail,
    token: normalizedToken,
    type: 'email',
  });

  if (error) {
    throw resolveMessage(error, 'invalid_code', 'Unable to verify your sign-in code.');
  }
}

export function isAppleSignInCancellation(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ERR_REQUEST_CANCELED'
  );
}

export async function signInWithApple() {
  const supabase = getSupabaseClient();
  const credential = await AppleAuthentication.signInAsync({
    requestedScopes: [
      AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
      AppleAuthentication.AppleAuthenticationScope.EMAIL,
    ],
  });

  if (!credential.identityToken) {
    throw new AppAuthError('sign_in_failed', 'Apple did not return a sign-in token. Please try again.');
  }

  const { error } = await supabase.auth.signInWithIdToken({
    provider: 'apple',
    token: credential.identityToken,
  });

  if (error) {
    throw resolveMessage(error, 'sign_in_failed', 'Unable to sign in with Apple right now.');
  }

  const fullName = getAppleFullName(credential);

  if (!fullName) {
    return;
  }

  const { error: profileError } = await supabase.auth.updateUser({
    data: { full_name: fullName },
  });

  if (profileError && __DEV__) {
    console.warn('[auth] Signed in with Apple, but could not save the Apple name.', {
      error: profileError,
    });
  }
}

export async function signInWithGoogle() {
  const supabase = getSupabaseClient();

  // PKCE needs secure randomness and SHA-256 to protect the authorization code.
  if (!globalThis.crypto?.getRandomValues || !globalThis.crypto?.subtle || typeof TextEncoder === 'undefined') {
    throw new AppAuthError('sign_in_failed', 'Secure Google sign-in is unavailable on this device.');
  }

  // Use this build's scheme so staging and local sign-ins return to the right app.
  const scheme = Constants.expoConfig?.scheme;

  if (typeof scheme !== 'string' || !scheme) {
    throw new AppAuthError('sign_in_failed', 'Google sign-in is not configured for this app.');
  }

  const redirectUrl = Linking.createURL('auth/callback', { scheme });
  // Supabase prepares the OAuth URL and PKCE verifier; the app opens the URL itself.
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: redirectUrl, skipBrowserRedirect: true },
  });

  if (error || !data.url) {
    throw new AppAuthError('sign_in_failed', 'Unable to start Google sign-in. Please try again.');
  }

  // Google authenticates in the system browser, then redirects back to the app.
  const result = await WebBrowser.openAuthSessionAsync(data.url, redirectUrl);

  // Closing the browser is a cancellation, not a sign-in error.
  if (result.type === 'cancel' || result.type === 'dismiss') {
    return false;
  }

  // Only accept a callback to the exact redirect URL requested above.
  if (result.type !== 'success' || result.url.split(/[?#]/, 1)[0] !== redirectUrl) {
    throw new AppAuthError('sign_in_failed', 'Unable to complete Google sign-in. Please try again.');
  }

  const { queryParams } = Linking.parse(result.url);
  const code = queryParams?.code;

  if (typeof code !== 'string' || !code) {
    throw new AppAuthError('sign_in_failed', 'Google sign-in did not return an authorization code.');
  }

  // Exchange the one-time code and stored PKCE verifier for a Supabase session.
  const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

  if (exchangeError) {
    throw new AppAuthError('sign_in_failed', 'Unable to complete Google sign-in. Please try again.');
  }

  return true;
}

export async function signOutUser() {
  const supabase = getSupabaseClient();
  const { error } = await supabase.auth.signOut();

  if (error) {
    throw resolveMessage(error, 'sign_out_failed', 'Unable to sign out right now.');
  }
}

export async function getCurrentSession(): Promise<AppAuthSession | null> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase.auth.getSession();

  if (error) {
    throw resolveMessage(error, 'session_unavailable', 'Unable to load your account session.');
  }

  return data.session?.user ? mapAppSession(data.session.user) : null;
}

export function onAuthStateChanged(
  callback: (event: AppAuthChangeEvent, session: AppAuthSession | null) => void,
): Subscription {
  const supabase = getSupabaseClient();
  const {
    data: { subscription },
  } = supabase.auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
    callback(event as AppAuthChangeEvent, session?.user ? mapAppSession(session.user) : null);
  });

  return subscription;
}

export async function fetchCurrentUserProfile(session: AppAuthSession): Promise<AppUserProfile> {
  const supabase = getSupabaseClient();
  const { data, error } = await supabase
    .from('users')
    .select('id, email, display_name, avatar_url, status')
    .eq('id', session.userId)
    .maybeSingle();

  if (error) {
    throw resolveMessage(error, 'unknown', 'Unable to load your account profile.');
  }

  const row = (data ?? null) as UserProfileRow | null;

  if (!row) {
    return mapFallbackProfile(session);
  }

  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    avatarUrl: row.avatar_url,
    status: row.status,
  };
}
