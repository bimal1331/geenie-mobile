import { useRef, useState } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, View } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';

import { SectionCard } from '@/components/app-screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { isAppleSignInCancellation } from '@/features/auth/services/auth-service';
import {
  authorizeGoogleForDeletion,
  deleteAccount,
  getAccountDeletionInfo,
} from '@/features/auth/services/delete-account-service';
import { ApiError } from '@/services/api/client';
import { useTheme } from '@/hooks/use-theme';

type SkippedRevocations = {
  apple: boolean;
  google: boolean;
};

type PendingGoogleAuthorization = {
  appleAuthorizationCode: string;
  skipped: SkippedRevocations;
};

export function DeleteAccountSection() {
  const theme = useTheme();
  const [isDeleting, setIsDeleting] = useState(false);
  const [pendingGoogleAuthorization, setPendingGoogleAuthorization] =
    useState<PendingGoogleAuthorization | null>(null);
  const [isContinuePromptVisible, setIsContinuePromptVisible] = useState(false);
  const authorizationToContinue = useRef<PendingGoogleAuthorization | null>(null);

  function offerManualRevocation(
    provider: 'apple' | 'google',
    skipped: SkippedRevocations,
  ) {
    const name = provider === 'apple' ? 'Apple' : 'Google';

    Alert.alert(
      `${name} access could not be disconnected`,
      `You can retry, or delete your Geenie account and disconnect Geenie in your ${name} account settings afterward.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Retry', onPress: () => void handleDelete(skipped) },
        {
          text: 'Delete anyway',
          style: 'destructive',
          onPress: () => void handleDelete({ ...skipped, [provider]: true }),
        },
      ],
    );
  }

  async function handleDelete(
    skipped = { apple: false, google: false },
    previousAppleAuthorizationCode?: string,
  ) {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);

    try {
      let appleAuthorizationCode = previousAppleAuthorizationCode;
      let googleAuthorization: {
        googleAuthorizationCode: string;
        googleCodeVerifier: string;
      } | undefined;
      const account = await getAccountDeletionInfo();

      if (!skipped.apple && !appleAuthorizationCode) {
        // Check linked identities, not the last sign-in method: an email session
        // can also belong to an account that has Apple linked.
        if (account.hasAppleIdentity) {
          try {
            if (Platform.OS !== 'ios' || !(await AppleAuthentication.isAvailableAsync())) {
              offerManualRevocation('apple', skipped);
              return;
            }

            const credential = await AppleAuthentication.signInAsync();
            appleAuthorizationCode = credential.authorizationCode ?? undefined;

            if (!appleAuthorizationCode) {
              offerManualRevocation('apple', skipped);
              return;
            }

            if (account.hasGoogleIdentity && !skipped.google) {
              // Let the Apple sheet fully close before offering the Google step.
              setPendingGoogleAuthorization({ appleAuthorizationCode, skipped });
              setIsContinuePromptVisible(true);
              return;
            }
          } catch (error) {
            // Cancelling the Apple prompt is not consent to delete the account.
            if (!isAppleSignInCancellation(error)) {
              offerManualRevocation('apple', skipped);
            }

            return;
          }
        }
      }

      if (account.hasGoogleIdentity && !skipped.google) {
        try {
          if (!account.googleClientId || !account.googleRedirectUri) {
            offerManualRevocation('google', skipped);
            return;
          }

          const authorization = await authorizeGoogleForDeletion(
            account.googleClientId,
            account.googleRedirectUri,
          );

          if (!authorization) {
            return;
          }

          googleAuthorization = authorization;
        } catch (error) {
          if (__DEV__) {
            // Do not log the error message: it can contain an OAuth URL or code.
            const errorName = error instanceof Error && /^[A-Za-z0-9_]+$/.test(error.name)
              ? error.name
              : 'UnknownError';
            const errorCode = error && typeof error === 'object' && 'code' in error
              && typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code)
              ? error.code
              : undefined;
            const browserSessionFailedToStart = error instanceof Error
              && error.message.includes('WebAuthSessionFailedToStartException');

            console.error('[DeleteAccount] Unable to start Google authorization', {
              errorName,
              errorCode,
              browserSessionFailedToStart,
            });
          }

          offerManualRevocation('google', skipped);
          return;
        }
      }

      const result = await deleteAccount({
        appleAuthorizationCode,
        continueWithoutAppleRevocation: skipped.apple,
        ...googleAuthorization,
        continueWithoutGoogleRevocation: skipped.google,
      });
      const appleInstructions = result.hasAppleIdentity && !result.appleRevoked
        ? '\n\nTo disconnect Apple Sign In, open iPhone Settings → your name → Sign in with Apple → Geenie → Delete / Stop Using.'
        : '';
      const cleanupInstructions = result.localCleanupFailed
        ? '\n\nSome data could not be cleared from this device. Delete the app from this device to remove its local data.'
        : '';

      const googleInstructions = result.hasGoogleIdentity && !result.googleRevoked
        ? '\n\nTo disconnect Google, open your Google Account → Third-party connections → Geenie → Stop using Sign in with Google.'
        : '';

      Alert.alert(
        'Account deleted',
        `Your Geenie account has been deleted.${appleInstructions}${googleInstructions}${cleanupInstructions}`,
      );
    } catch (error) {
      // A failed Apple revocation leaves the account intact until the user
      // explicitly retries or chooses the manual-unlink fallback.
      if (error instanceof ApiError && error.code === 'apple_revocation_failed') {
        offerManualRevocation('apple', skipped);
        return;
      }

      if (error instanceof ApiError && error.code === 'google_revocation_failed') {
        offerManualRevocation('google', skipped);
        return;
      }

      const message = error instanceof Error ? error.message : 'Please try again.';

      Alert.alert(
        'Deletion could not be confirmed',
        `${message}\n\nIf the connection was interrupted, check your account before trying again.`,
      );
    } finally {
      setIsDeleting(false);
    }
  }

  function confirmDelete() {
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your account, saved bundles, practice schedule, listening history, and settings. You may be asked to confirm your linked Apple or Google account to disconnect it. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => void handleDelete() },
      ],
    );
  }

  function dismissContinuePrompt() {
    authorizationToContinue.current = null;
    setIsContinuePromptVisible(false);
  }

  function continueAfterPromptDismissed() {
    const pending = authorizationToContinue.current;
    authorizationToContinue.current = null;
    setPendingGoogleAuthorization(null);

    if (pending) {
      // Wait until iOS has dismissed our prompt before opening Google's browser.
      void handleDelete(pending.skipped, pending.appleAuthorizationCode);
    }
  }

  return (
    <SectionCard
      title="Account management"
      description="Permanently remove your account and associated data.">
      {!pendingGoogleAuthorization ? (
        <Pressable
          accessibilityRole="button"
          disabled={isDeleting}
          onPress={confirmDelete}
          style={({ pressed }) => [styles.buttonPressable, (pressed || isDeleting) && styles.dimmed]}>
          <ThemedView type="backgroundSelected" style={styles.button}>
            <ThemedText type="smallBold">{isDeleting ? 'Deleting account...' : 'Delete account'}</ThemedText>
          </ThemedView>
        </Pressable>
      ) : null}
      <Modal
        animationType="fade"
        transparent
        visible={isContinuePromptVisible}
        onRequestClose={dismissContinuePrompt}
        onDismiss={continueAfterPromptDismissed}>
        <View style={[styles.promptOverlay, { backgroundColor: theme.modalScrim }]}>
          <ThemedView type="backgroundElement" style={styles.continueSection} accessibilityViewIsModal>
            <ThemedText type="subtitle">Continue to Google</ThemedText>
            <ThemedText>
              Apple authorization is ready. Continue to confirm your linked Google account.
              Your Geenie account has not been deleted yet.
            </ThemedText>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (!pendingGoogleAuthorization || authorizationToContinue.current) {
                  return;
                }

                authorizationToContinue.current = pendingGoogleAuthorization;
                setIsContinuePromptVisible(false);
              }}
              style={({ pressed }) => [styles.promptButton, pressed && styles.dimmed]}>
              <ThemedView type="backgroundSelected" style={styles.button}>
                <ThemedText type="smallBold">Continue to Google</ThemedText>
              </ThemedView>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={dismissContinuePrompt}
              style={styles.cancelButton}>
              <ThemedText type="smallBold">Cancel deletion</ThemedText>
            </Pressable>
          </ThemedView>
        </View>
      </Modal>
    </SectionCard>
  );
}

const styles = StyleSheet.create({
  buttonPressable: {
    alignSelf: 'flex-start',
    borderRadius: 999,
  },
  button: {
    minHeight: 48,
    borderRadius: 999,
    paddingHorizontal: Spacing.four,
    alignItems: 'center',
    justifyContent: 'center',
  },
  continueSection: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 24,
    padding: Spacing.four,
    gap: Spacing.three,
  },
  promptOverlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.four,
  },
  promptButton: {
    alignSelf: 'stretch',
    borderRadius: 999,
  },
  cancelButton: {
    alignItems: 'center',
    padding: Spacing.two,
  },
  dimmed: {
    opacity: 0.6,
  },
});
