// OpenCal builds as three variants of one codebase, chosen at build time with OPENCAL_VARIANT:
//
// - default: the preview build that updates over the air through EAS Update. It uses the
//   `.ota` application id from app.json so it can sit next to (or replace) the F-Droid app.
// - fdroid: the build F-Droid compiles from source. It has no remote code loading and owns the
//   clean `com.boazcohen.opencal` id, which must stay stable once published.
//
// - next: a design or feature under test. Its own id, name and link scheme, so it installs beside the
//   real app with its own data, and no updates, so a push to main can't replace what is being tested.
//
// Metro swaps expo-updates for a stub in the fdroid and next variants (see metro.config.js), and the
// F-Droid recipe uninstalls the package so it never reaches the APK.
module.exports = ({ config }) => {
  const variant = process.env.OPENCAL_VARIANT;
  if (variant !== 'fdroid' && variant !== 'next') return config;

  // eslint-disable-next-line no-unused-vars
  const { updates, runtimeVersion, owner, extra, ...rest } = config;
  if (variant === 'next') {
    return { ...rest, name: 'OpenCal New', scheme: 'opencalnext', android: { ...config.android, package: 'com.boazcohen.opencal.next' } };
  }
  return {
    ...rest,
    android: { ...config.android, package: 'com.boazcohen.opencal' },
  };
};
