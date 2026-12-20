const { withAndroidManifest, AndroidConfig } = require('expo/config-plugins');

const USAGE_PERMISSION = 'android.permission.PACKAGE_USAGE_STATS';

function ensureToolsNamespace(androidManifest) {
  androidManifest.manifest.$ = androidManifest.manifest.$ ?? {};
  if (!androidManifest.manifest.$['xmlns:tools']) {
    androidManifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  }
}

function ensureUsagePermission(androidManifest) {
  const manifest = androidManifest.manifest;
  if (!manifest['uses-permission']) {
    manifest['uses-permission'] = [];
  }

  const existing = manifest['uses-permission'].find(
    (item) => item.$?.['android:name'] === USAGE_PERMISSION,
  );

  if (existing) {
    existing.$['tools:ignore'] = 'ProtectedPermissions';
    return;
  }

  manifest['uses-permission'].push({
    $: {
      'android:name': USAGE_PERMISSION,
      'tools:ignore': 'ProtectedPermissions',
    },
  });
}

function ensureLauncherQueries(androidManifest) {
  const manifest = androidManifest.manifest;
  if (!manifest.queries) {
    manifest.queries = [];
  }

  const alreadyPresent = manifest.queries.some((query) =>
    query.intent?.some(
      (intent) =>
        intent.action?.some((action) => action.$?.['android:name'] === 'android.intent.action.MAIN') &&
        intent.category?.some((category) => category.$?.['android:name'] === 'android.intent.category.LAUNCHER'),
    ),
  );

  if (alreadyPresent) return;

  manifest.queries.push({
    intent: [
      {
        action: [{ $: { 'android:name': 'android.intent.action.MAIN' } }],
        category: [{ $: { 'android:name': 'android.intent.category.LAUNCHER' } }],
      },
    ],
  });
}

function withUsageStats(config) {
  return withAndroidManifest(config, (config) => {
    const androidManifest = config.modResults;
    ensureToolsNamespace(androidManifest);
    ensureUsagePermission(androidManifest);
    ensureLauncherQueries(androidManifest);
    AndroidConfig.Manifest.getMainApplicationOrThrow(androidManifest);
    return config;
  });
}

module.exports = withUsageStats;
