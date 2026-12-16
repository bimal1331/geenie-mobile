# Auth And Access

This document explains how the mobile app currently authenticates users and how
that maps to app-owned data.

## High-level flow

```text
Guest user
  -> no auth session
  -> can browse guest-safe mobile features

Signed-in user
  -> Supabase Auth session
  -> public.users profile
  -> user-owned data such as user_settings
```

## Sign-in methods

The mobile app supports Supabase email OTP, native iOS Sign in with Apple, and
browser-based Google sign-in:

```text
Profile screen
  -> sendEmailOtp(email)
  -> verifyEmailOtp(email, code)
  -> Supabase Auth session
  -> AuthProvider resolves public.users profile
```

```text
Profile screen on iOS
  -> Apple native authorization sheet
  -> Supabase signInWithIdToken(Apple identity token)
  -> Supabase Auth session
  -> AuthProvider resolves public.users profile
```

The app requests Apple name and email scopes. Apple supplies a user's name only
on their first authorization, so the auth service writes that name to Supabase
user metadata when it is available. The Apple button is only rendered when iOS
reports that native Apple authentication is available.

Google sign-in uses Supabase OAuth with PKCE and returns through the app's
environment-specific URL scheme. The Supabase project's allowed redirect URLs
must include `geeniemobile-staging://auth/callback` for staging and
`geeniemobile://auth/callback` for the default app. Google Cloud's redirect URI
remains the Supabase Auth callback, not the app deep link. Native crypto is
installed before the Supabase client is created so PKCE uses secure randomness.

Relevant code:

- [src/features/auth/services/auth-service.ts](/Users/bimalkumar/code/geenie/geenie-mobile/src/features/auth/services/auth-service.ts)
- [src/features/auth/components/auth-provider.tsx](/Users/bimalkumar/code/geenie/geenie-mobile/src/features/auth/components/auth-provider.tsx)
- [src/features/auth/components/profile-auth-panel.tsx](/Users/bimalkumar/code/geenie/geenie-mobile/src/features/auth/components/profile-auth-panel.tsx)

## Session model inside the app

The mobile app now keeps an app-owned auth session shape in state instead of
storing the raw Supabase `Session`.

That session exposes:

- `userId`
- `email`
- `displayName`
- `avatarUrl`
- `provider`

This keeps Supabase-specific session details boxed into the auth service layer
and makes future auth-provider migration easier.

## User data flow

```text
Supabase Auth
  auth.users
      |
      | trigger / sync path
      v
public.users
      |
      +--> public.user_settings
      +--> public.user_practice_slots
      +--> future favorites / playlists / library / progress
```

### Signed-in settings sync

Playback settings work in two stages:

1. local settings hydrate from device storage
2. if a user is signed in, settings sync to `public.user_settings`

Relevant code:

- [src/features/settings/store/settings-store.ts](/Users/bimalkumar/code/geenie/geenie-mobile/src/features/settings/store/settings-store.ts)
- [src/features/settings/components/settings-sync-provider.tsx](/Users/bimalkumar/code/geenie/geenie-mobile/src/features/settings/components/settings-sync-provider.tsx)

## Relation to admin users

Mobile users and admin users can look identical in:

- `auth.users`
- `public.users`

The difference is that admins also have a row in `public.admin_users`, which
the admin dashboard checks before allowing dashboard access.

So auth method does not define role. Authorization comes from app tables.

## Account deletion

Profile allows signed-in users to confirm permanent account deletion. The mobile
API derives the account ID from the authenticated session and deletes the Auth
user and its cascading app data. The app clears its local session, playback
state, settings, listening resume point, and scheduled practice reminders.

For an Apple-linked account, the app requests fresh Apple authorization. The
server verifies that identity against the linked Supabase identity and revokes
the Apple token before deleting the account, without retaining Apple tokens.
If authorization or revocation fails, the user can explicitly proceed and is
then directed to revoke access manually in Apple Account settings. Cancelling
Apple's authorization prompt leaves the Geenie account intact.

For Google-linked accounts, a deletion-only OAuth request gets a fresh code
without signing into Supabase or changing the current session. The mobile app
checks the callback state and uses PKCE; the server verifies the Google subject
against the linked identity before revoking. If Google disconnection fails, the
user may explicitly delete anyway and disconnect manually. Google cancellation
leaves the Geenie account intact. Provider revocation and account deletion are
separate operations, so a retry may be necessary after partial success.

When both Apple and Google identities are linked, the app pauses after the Apple
sheet and asks the user to continue to Google. Cancelling this intermediate
step discards the Apple authorization code without deleting the account.
