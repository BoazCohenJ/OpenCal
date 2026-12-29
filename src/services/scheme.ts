import Constants from 'expo-constants';

const scheme = Constants.expoConfig?.scheme;

/** The link scheme of this build (`opencal`, or its own in the side-by-side build; see app.config.js). */
export const APP_SCHEME: string = (Array.isArray(scheme) ? scheme[0] : scheme) || 'opencal';
