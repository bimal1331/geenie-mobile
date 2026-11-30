import { useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet } from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';

import { SectionCard } from '@/components/app-screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { isAppleSignInCancellation } from '@/features/auth/services/auth-service';
import { deleteAccount, getAccountDeletionInfo } from '@/features/auth/services/delete-account-service';
import { ApiError } from '@/services/api/client';

export function DeleteAccountSection() {
  const [isDeleting, setIsDeleting] = useState(false);

  function offerManualRevocation() {
    Alert.alert(
      'Apple access could not be disconnected',
      'You can retry, or delete your Geenie account and disconnect Geenie from Sign in with Apple in your Apple Account settings afterward.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Retry', onPress: () => void handleDelete() },
        {
          text: 'Delete anyway',
          style: 'destructive',
          onPress: () => void handleDelete(true),
        },
      ],
    );
  }

  async function handleDelete(continueWithoutAppleRevocation = false) {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);

    try {
      let appleAuthorizationCode: string | undefined;

      if (!continueWithoutAppleRevocation) {
        // Check linked identities, not the last sign-in method: an email session
        // can also belong to an account that has Apple linked.
        const account = await getAccountDeletionInfo();

        if (account.hasAppleIdentity) {
          try {
            if (Platform.OS !== 'ios' || !(await AppleAuthentication.isAvailableAsync())) {
              offerManualRevocation();
              return;
            }

            const credential = await AppleAuthentication.signInAsync();
            appleAuthorizationCode = credential.authorizationCode ?? undefined;

            if (!appleAuthorizationCode) {
              offerManualRevocation();
              return;
            }
          } catch (error) {
            // Cancelling the Apple prompt is not consent to delete the account.
            if (!isAppleSignInCancellation(error)) {
              offerManualRevocation();
            }

            return;
          }
        }
      }

      const result = await deleteAccount({ appleAuthorizationCode, continueWithoutAppleRevocation });
      const appleInstructions = result.hasAppleIdentity && !result.appleRevoked
        ? '\n\nTo disconnect Apple Sign In, open iPhone Settings → your name → Sign in with Apple → Geenie → Delete / Stop Using.'
        : '';
      const cleanupInstructions = result.localCleanupFailed
        ? '\n\nSome data could not be cleared from this device. Delete the app from this device to remove its local data.'
        : '';

      Alert.alert('Account deleted', `Your Geenie account has been deleted.${appleInstructions}${cleanupInstructions}`);
    } catch (error) {
      // A failed Apple revocation leaves the account intact until the user
      // explicitly retries or chooses the manual-unlink fallback.
      if (error instanceof ApiError && error.code === 'apple_revocation_failed') {
        offerManualRevocation();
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
      'This permanently deletes your account, saved bundles, practice schedule, listening history, and settings. Dashboard access linked to this account will also be removed. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete account', style: 'destructive', onPress: () => void handleDelete() },
      ],
    );
  }

  return (
    <SectionCard
      title="Account management"
      description="Permanently remove your account and associated data.">
      <Pressable
        accessibilityRole="button"
        disabled={isDeleting}
        onPress={confirmDelete}
        style={({ pressed }) => [styles.buttonPressable, (pressed || isDeleting) && styles.dimmed]}>
        <ThemedView type="backgroundSelected" style={styles.button}>
          <ThemedText type="smallBold">{isDeleting ? 'Deleting account...' : 'Delete account'}</ThemedText>
        </ThemedView>
      </Pressable>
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
  dimmed: {
    opacity: 0.6,
  },
});
