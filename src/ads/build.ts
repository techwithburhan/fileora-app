import { Platform } from 'react-native';

/**
 * Whether this build has Fileora's own AdMob App ID. Without it the build uses Google's sample App
 * ID, which can only serve Google's test ads: then the app shows ads only when App Center → Ads →
 * "Test ads" is on.
 *
 * app 1.5: Android has Fileora's App ID built in (app.json, AdMob → Apps → fileora:
 * ca-app-pub-7141306180563887~9063758642). The App ID is read by the Google Mobile Ads SDK from the
 * Android manifest when the app starts, so it can't come from App Center: changing it needs a new
 * build. The ad unit IDs (one per placement) stay in App Center → Ads.
 *
 * iOS: still Google's sample App ID until the repository variable ADMOB_IOS_APP_ID is set (the iOS
 * workflow then writes it into Info.plist and app.json and sets ADMOB_APP_ID_LIVE below to true).
 */
export const ADMOB_APP_ID_LIVE = false;
const ANDROID_APP_ID_BUILT_IN = true;

/** This platform's build has a real App ID (real ad unit IDs from App Center can serve ads). */
export const ADMOB_LIVE = Platform.OS === 'android' ? ANDROID_APP_ID_BUILT_IN || ADMOB_APP_ID_LIVE : ADMOB_APP_ID_LIVE;
