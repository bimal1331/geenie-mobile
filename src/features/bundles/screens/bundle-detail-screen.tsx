import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { Image } from 'expo-image';

import { AppScreen } from '@/components/app-screen';
import { ThemedView } from '@/components/themed-view';
import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useAuthStore } from '@/features/auth/store/auth-store';
import { useBundleDetail } from '@/features/bundles/hooks/use-bundle-detail';
import { updateCachedBundleSaved } from '@/features/bundles/store/bundle-detail-store';
import { invalidateSavedBundles } from '@/features/bundles/store/saved-bundles-store';
import {
  removeBundleFromLibrary,
  saveBundleToLibrary,
} from '@/features/bundles/services/bundle-service';
import { usePlayerStore } from '@/features/player/store/player-store';
import { useTheme } from '@/hooks/use-theme';
import { Pressable, StyleSheet, View } from 'react-native';

type BundleDetailScreenProps = {
  slug: string | null;
};

export function BundleDetailScreen({ slug }: BundleDetailScreenProps) {
  const router = useRouter();
  const theme = useTheme();
  const { bundle, isLoading, error } = useBundleDetail(slug);
  const playBundle = usePlayerStore((state) => state.playBundle);
  const session = useAuthStore((state) => state.session);
  const authStatus = useAuthStore((state) => state.status);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const remainingAffirmationCount =
    bundle?.isLocked ? Math.max(bundle.affirmationCount - 5, 0) : 0;

  useEffect(() => {
    setIsSaved(Boolean(bundle?.isSaved));
  }, [bundle?.id, bundle?.isSaved]);

  function handleBack() {
    if (router.canGoBack()) {
      router.back();
      return;
    }

    router.replace('/explore');
  }

  async function handleToggleSaved() {
    if (!bundle) {
      return;
    }

    if (!session) {
      router.push('/profile');
      return;
    }

    setIsSaving(true);
    setSaveError(null);

    try {
      const requestedUserId = session.userId;

      if (isSaved) {
        await removeBundleFromLibrary(bundle.slug);
      } else {
        await saveBundleToLibrary(bundle.slug);
      }

      if (useAuthStore.getState().session?.userId !== requestedUserId) {
        return;
      }

      const nextIsSaved = !isSaved;
      updateCachedBundleSaved(bundle.slug, nextIsSaved);
      invalidateSavedBundles(requestedUserId);
      setIsSaved(nextIsSaved);
    } catch (caughtError) {
      setSaveError(
        caughtError instanceof Error ? caughtError.message : 'Unable to update your library.',
      );
    } finally {
      setIsSaving(false);
    }
  }

  function handlePlay() {
    if (!bundle || bundle.isLocked) {
      return;
    }

    playBundle(bundle);
    router.push(`/player/${bundle.slug}`);
  }

  return (
    <AppScreen
      headerLeft={
        <Pressable onPress={handleBack} style={({ pressed }) => pressed && styles.pressed}>
          <ThemedView type="backgroundElement" style={styles.backButton}>
            <SymbolView name="chevron.left" tintColor={theme.text} size={18} />
          </ThemedView>
        </Pressable>
      }
      title={bundle?.title ?? 'Bundle'}
      description={
        bundle?.description ??
        'Affirmations in this bundle are arranged as a guided listening sequence.'
      }>
      {bundle?.coverImageUrl ? (
        <ThemedView
          type="backgroundElement"
          style={[styles.coverFrame, { borderColor: theme.borderSoft }]}>
          <Image
            accessibilityLabel={`${bundle.title} cover image`}
            contentFit="cover"
            source={{ uri: bundle.coverImageUrl }}
            style={styles.coverImage}
          />
        </ThemedView>
      ) : null}

      {isLoading ? (
        <ThemedView
          type="backgroundElement"
          style={[
            styles.stateCard,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.borderSoft },
          ]}>
          <ThemedText themeColor="textSecondary">Loading bundle...</ThemedText>
        </ThemedView>
      ) : null}

      {!isLoading && error ? (
        <ThemedView
          type="backgroundElement"
          style={[
            styles.stateCard,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.borderSoft },
          ]}>
          <ThemedText themeColor="textSecondary">{error}</ThemedText>
        </ThemedView>
      ) : null}

      {!isLoading && !error && bundle?.items.length === 0 ? (
        <ThemedView
          type="backgroundElement"
          style={[
            styles.stateCard,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.borderSoft },
          ]}>
          <ThemedText themeColor="textSecondary">
            This bundle does not have any affirmations yet.
          </ThemedText>
        </ThemedView>
      ) : null}

      {!isLoading && !error && bundle && bundle.items.length > 0 ? (
        <>
          {bundle.isLocked ? (
            <ThemedView
              type="backgroundElement"
              style={[
                styles.lockedNotice,
                { backgroundColor: theme.surfaceElevated, borderColor: theme.borderSoft },
              ]}>
              <SymbolView name="lock.fill" tintColor={theme.accentSecondary} size={16} />
              <ThemedText themeColor="textSecondary" style={styles.lockedNoticeText}>
                Premium required to play this bundle. You can read the first five affirmations below.
              </ThemedText>
            </ThemedView>
          ) : null}

          <View style={styles.actionRow}>
            <Pressable
              accessibilityState={{ disabled: bundle.isLocked }}
              disabled={bundle.isLocked}
              onPress={handlePlay}
              style={({ pressed }) => [
                styles.actionButtonPressable,
                bundle.isLocked && styles.disabled,
                pressed && styles.pressed,
              ]}>
              <ThemedView
                type={bundle.isLocked ? 'backgroundElement' : 'backgroundSelected'}
                style={styles.startButton}>
                <ThemedText type="smallBold">
                  {bundle.isLocked ? 'Premium required' : 'Play'}
                </ThemedText>
              </ThemedView>
            </Pressable>

          <Pressable
            disabled={authStatus === 'loading' || isSaving}
            onPress={handleToggleSaved}
            style={({ pressed }) => [styles.actionButtonPressable, pressed && styles.pressed]}>
            <ThemedView
              type={isSaved ? 'backgroundSelected' : 'backgroundElement'}
              style={[
                styles.saveButton,
                isSaved
                  ? {
                      backgroundColor: theme.backgroundSelected,
                      borderWidth: 0,
                    }
                  : {
                      backgroundColor: theme.surfaceElevatedStrong,
                      borderColor: theme.borderStrong,
                    },
              ]}>
              <ThemedText
                type="smallBold"
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.72}
                style={styles.actionButtonLabel}>
                {!session
                  ? 'Sign in to save'
                  : isSaving
                    ? 'Saving...'
                    : isSaved
                      ? 'Remove from Library'
                      : 'Save to Library'}
              </ThemedText>
            </ThemedView>
            </Pressable>
          </View>
        </>
      ) : null}

      {saveError ? (
        <ThemedView
          type="backgroundElement"
          style={[
            styles.stateCard,
            { backgroundColor: theme.surfaceElevated, borderColor: theme.borderSoft },
          ]}>
          <ThemedText themeColor="textSecondary">{saveError}</ThemedText>
        </ThemedView>
      ) : null}

      {!isLoading &&
        !error &&
        bundle?.items.map((item) => (
          <ThemedView
            key={`${item.affirmationId}-${item.orderIndex}`}
            style={[
              styles.itemCard,
              { backgroundColor: theme.surfaceElevated, borderColor: theme.borderSoft },
            ]}>
            <ThemedText style={[styles.itemText, { color: theme.textDisplay }]}>
              {item.text}
            </ThemedText>
          </ThemedView>
        ))}

      {!isLoading &&
        !error &&
        bundle?.isLocked &&
        remainingAffirmationCount > 0 ? (
        <ThemedView
          type="backgroundSelected"
          style={[
            styles.moreAffirmationsCard,
            { backgroundColor: theme.backgroundSelected, borderColor: theme.borderSoft },
          ]}>
          <SymbolView name="sparkles" tintColor={theme.accentSecondary} size={20} />
          <View style={styles.moreAffirmationsCopy}>
            <ThemedText
              adjustsFontSizeToFit
              minimumFontScale={0.7}
              numberOfLines={1}
              style={[styles.moreAffirmationsTitle, { color: theme.textDisplay }]}>
              {remainingAffirmationCount} more{' '}
              {remainingAffirmationCount === 1 ? 'affirmation' : 'affirmations'}
            </ThemedText>
            <ThemedText themeColor="textSecondary" style={styles.moreAffirmationsHint}>
              Unlock Premium to continue with the full bundle.
            </ThemedText>
          </View>
        </ThemedView>
      ) : null}
    </AppScreen>
  );
}

const styles = StyleSheet.create({
  stateCard: {
    borderRadius: Spacing.four,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    borderWidth: 1,
  },
  backButton: {
    alignSelf: 'flex-start',
    borderRadius: 999,
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  startButton: {
    borderRadius: 999,
    paddingHorizontal: Spacing.five,
    paddingVertical: Spacing.three,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionRow: {
    flexDirection: 'row',
    gap: Spacing.three,
  },
  actionButtonPressable: {
    flex: 1,
  },
  disabled: {
    opacity: 0.56,
  },
  lockedNotice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.two,
    borderRadius: Spacing.four,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.three,
    borderWidth: 1,
  },
  lockedNoticeText: {
    flex: 1,
    lineHeight: 20,
  },
  saveButton: {
    borderRadius: 999,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.three,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  itemCard: {
    borderRadius: Spacing.four,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    borderWidth: 1,
  },
  itemText: {
    fontSize: 18,
    lineHeight: 28,
  },
  moreAffirmationsCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.three,
    borderRadius: Spacing.four,
    paddingHorizontal: Spacing.four,
    paddingVertical: Spacing.four,
    borderWidth: 1,
  },
  moreAffirmationsCopy: {
    flex: 1,
    gap: Spacing.half,
  },
  moreAffirmationsTitle: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: 600,
  },
  moreAffirmationsHint: {
    fontSize: 15,
    lineHeight: 21,
  },
  coverFrame: {
    aspectRatio: 16 / 9,
    borderRadius: Spacing.four,
    borderWidth: 1,
    overflow: 'hidden',
  },
  coverImage: {
    width: '100%',
    height: '100%',
  },
  actionButtonLabel: {
    textAlign: 'center',
  },
});
