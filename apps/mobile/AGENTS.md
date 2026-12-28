# Huriro Mobile (`apps/mobile`)

Expo SDK 58 + React Native 0.88 + Expo Router + Uniwind companion client (§18).

## Non-negotiables

- Reuse workspace packages (`@huriro/contracts`, `@huriro/domain`, `@huriro/sync-client`, `@huriro/i18n`, `@huriro/design-tokens`, `@huriro/editor`, `@huriro/env`) rather than duplicating logic.
- Persist local replica and offline outbox in `expo-sqlite` via `SqliteReplicaStorage`; store tokens exclusively in `expo-secure-store`.
- Push notifications carry hint payloads only (`notificationId`, `entityType`, `entityId`, `deepLink`) — fetch full content after verifying session/workspace context.
- Billing and checkout are **web-only** (Polar international + Flutterwave African Mobile Money); never initiate checkout or IAP from mobile.
- `lib0/webcrypto` (transitive via yjs) is redirected to `src/lib/lib0-webcrypto-shim.ts` in `metro.config.js` — lib0's `react-native` export condition requires the uninstallable `isomorphic-webcrypto` package. Never install `isomorphic-webcrypto` or patch lib0; randomness comes from `src/lib/crypto-polyfill.ts` (OS CSPRNG via `expo.uuidv4`), so no extra native dependency is needed.
- Keep `heroui-native` at `>=1.1.2` while `tailwind-variants` is v4: 1.1.1 passes `twMergeConfig` through the v4-default entry and crashes during module evaluation. Do not patch `node_modules`; either upgrade HeroUI Native or deliberately use `tailwind-variants` v3.
- Do not add `react-native-enriched-markdown` to root `trustedDependencies` (§19.6 keeps third-party install scripts blocked and avoids ~200 MB downloads in non-mobile CI jobs). Native assets are enabled in `apps/mobile/package.json` (`enriched-markdown`) and restored fail-fast via `scripts/fetch-enriched-markdown-assets.ts` (root `postinstall --if-eas` runs before `pod install` on iOS and Gradle on Android; local `prebuild-*` scripts call it for the target platform). Keep `apps/mobile/package.json` as the sole `enriched-markdown` config block.
