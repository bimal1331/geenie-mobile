# Mobile Architecture

## Stack

- Expo SDK 57 with Expo Router
- React Native and Expo Image/Audio
- Zustand for app state and persisted playback settings
- Supabase client for email-OTP authentication and user-owned settings
- Admin-hosted mobile HTTP API for bundles, library behavior, and music catalog

## Navigation

```text
(tabs)
  Home        daily rhythm and practice launch point
  Explore     published bundle catalog
  Library     signed-in user's saved bundles
  Profile     email OTP account flow

/bundles/:slug  bundle detail
/categories/:id Explore category bundle list
/player/:slug   bundle player
/practice/:id   create or edit a recurring practice (`new` creates one)
```

The tab layout also renders the mini-player dock. Root providers initialize
authentication, settings synchronization, and player audio coordination.

## Feature boundaries

- `features/bundles`: catalog/detail data, saved bundles, and bundle screens
- `features/player`: playback session state, audio engines, player screens, and
  the mini-player
- `features/music`: background-music catalog
- `features/auth`: email OTP and app-owned session shape
- `features/settings`: local persistence and signed-in user-settings sync
- `features/practice`: signed-in recurring bundle plans, Home's daily-rhythm
  surface, and device-local reminder scheduling
- `features/listening`: server-backed listening history and Home progress
  summaries
- `services/api`: authenticated/optional request client for admin-hosted mobile
  endpoints

## Data flow

```text
Explore or Library screen
  -> bundle hooks
  -> bundle service
  -> admin /api/mobile/*
  -> selected bundle detail
  -> player store and audio coordinator
```

Guests can browse and play free content. The admin API resolves a viewer-specific
`isLocked` field for Premium bundles; locked detail responses contain only five
text previews and no audio URLs. Signing in enables saved bundles and syncs
playback settings to `public.user_settings`.

Bundle details are shared in memory by the bundle, Home, and player screens,
keyed by account and voice selection. Concurrent loads share a request; account
changes clear the cache, and library changes update saved status. Cached details
are reused until an explicit refresh, an account change, or an app restart, so
editorial or entitlement changes made elsewhere are not immediately reflected.
The API independently checks access when issuing each batch of audio URLs.

Saved bundles are cached in memory per account. Library loads them on demand,
reuses the result across visits, and reloads after a save or removal invalidates
the cache. Account changes clear it. Changes made elsewhere are reflected after
an explicit refresh, account change, or app restart.

Practice plans are synced through the mobile API into `public.user_practice_slots`.
The plan itself is server-owned; Expo local-notification identifiers stay on the
device and are rebuilt whenever the signed-in plan is refreshed. This avoids a
push-notification server for explicit user schedules while preserving the plan
across devices and reinstalls.

The current user's practice slots are shared in memory across Home, the editor,
and reminder synchronization. They load once per sign-in and refresh after an
edit; returning to Home or foregrounding the app does not fetch them again.
Changes made on another device appear after restarting or signing in again.

Home shares an in-memory weekly listening history between progress and daily
rhythm. It reloads after a recorded play or a new week, and updates today's view
when the local date changes. History recorded on another device appears after
the next reload, such as when this device records a play or the app restarts.

The canonical mobile API contract lives in the sibling Admin repository at
`geenie-admin/docs/MOBILE_API.md`. Do not duplicate endpoint contracts here;
update that document when changing the backend contract.

Playback requests up to ten temporary affirmation URLs from the mobile API at
a time, reusing them until shortly before expiry. Bundle details provide asset
IDs without signing URLs. Each batch checks access again. Music URLs are renewed
when the selected track is loaded or playback resumes after the cached URL ages.

Affirmation playback downloads authorized audio on demand into the app's
temporary cache and reuses it for up to 60 minutes. The cache targets a maximum
of 100 MiB, removing expired and older files when audio is loaded. The OS may
purge cached files at any time; playback falls back to streaming if caching
fails. Cached files can remain until a later cleanup or OS purge. Background
music is not included in this cache.
