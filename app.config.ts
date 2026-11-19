import type { ConfigContext, ExpoConfig } from "expo/config";

const STAGING_BUNDLE_IDENTIFIER = "com.bimal13.geeniemobile.staging";

/**
 * Keeps the default app configuration for local development, while giving the
 * staging build a distinct native identity so both apps can be installed on a
 * device at the same time.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  if (process.env.APP_VARIANT !== "staging") {
    return config;
  }

  return {
    ...config,
    name: "Geenie Staging",
    scheme: "geeniemobile-staging",
    ios: {
      ...config.ios,
      bundleIdentifier: STAGING_BUNDLE_IDENTIFIER,
    },
    android: {
      ...config.android,
      package: STAGING_BUNDLE_IDENTIFIER,
    },
    extra: {
      ...config.extra,
      appVariant: "staging",
    },
  };
};
