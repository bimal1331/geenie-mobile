import { useState } from 'react';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { SectionCard } from '@/components/app-screen';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { deleteAccount } from '@/features/auth/services/delete-account-service';

export function DeleteAccountSection() {
  const [isDeleting, setIsDeleting] = useState(false);

  async function handleDelete() {
    if (isDeleting) {
      return;
    }

    setIsDeleting(true);

    try {
      const result = await deleteAccount();
      const appleInstructions = result.hasAppleIdentity
        ? '\n\nTo disconnect Apple Sign In, open iPhone Settings → your name → Sign in with Apple → Geenie → Delete / Stop Using.'
        : '';
      const cleanupInstructions = result.localCleanupFailed
        ? '\n\nSome data could not be cleared from this device. Delete the app from this device to remove its local data.'
        : '';

      Alert.alert('Account deleted', `Your Geenie account has been deleted.${appleInstructions}${cleanupInstructions}`);
    } catch (error) {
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
