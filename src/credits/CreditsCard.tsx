/**
 * app 1.3 — Settings → Credits (App Center → Credits, plugin 2.29+):
 *   CreditsBanner: "Please renew credits" at the top of Settings once ads are due;
 *   CreditsCard:   "{limit} MB usable", "{left} MB left", the bar (green, amber from 80%, red from
 *                  App Center's threshold, a tick at the threshold), "{used} MB used" /
 *                  "Ads start at {pct}%" and the "Renew credits" button, plus a short note;
 *   CreditsAdBox:  the dashed ad box shown from the threshold on (the site's own ad from App Center,
 *                  otherwise the AdMob banner when one is live, otherwise only the text).
 * Every number comes from useCredits(); nothing is hard-coded.
 */
import React, { useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import Text from '../i18n/Text';
import { showRenewNotice } from './RenewNotice';
import PressableScale from '../components/PressableScale';
import AdBanner from '../ads/AdBanner';
import {
  fmtMB,
  renewCredits,
  useCredits,
  CreditsView,
  RenewResult,
} from './credits';
import { glass, Theme } from '../theme';
import { type } from '../typography';
import { tr } from '../i18n/i18n';

const GREEN = '#3FCF8E';
const AMBER = '#F2B33D';
const RED = '#E5484D';
const BLUE = '#2A63C9';

function palette(theme: Theme) {
  return theme.dark
    ? {
        bannerBg: '#3A1F23',
        bannerLine: '#7A3037',
        bannerInk: '#FFD7D9',
        track: '#2C3340',
        tick: '#FFFFFF',
        lowLine: '#7A3037',
        lowBg: '#241A1E',
        lowInk: '#FF9EA2',
        adLine: '#5B6472',
      }
    : {
        bannerBg: '#FDECEC',
        bannerLine: '#F0B4B7',
        bannerInk: '#8A1C22',
        track: '#E3E6EB',
        tick: '#1D2327',
        lowLine: '#F0B4B7',
        lowBg: '#FFF7F7',
        lowInk: '#B42318',
        adLine: '#A3AAB5',
      };
}

function barColour(v: CreditsView) {
  if (v.atThreshold) return RED;
  if (v.share >= 80) return AMBER;
  return GREEN;
}

function Warn({ color }: { color: string }) {
  return (
    <Svg
      width={18}
      height={18}
      viewBox="0 0 24 24"
      accessibilityElementsHidden
      importantForAccessibility="no"
    >
      <Path
        fill={color}
        d="M12 2 1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z"
      />
    </Svg>
  );
}

export function CreditsBanner({ theme }: { theme: Theme }) {
  const v = useCredits();
  if (!v.on || !v.atThreshold || !v.cfg?.show_banner) return null;
  const p = palette(theme);
  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: p.bannerBg, borderColor: p.bannerLine },
      ]}
      accessibilityRole="alert"
    >
      <Warn color={p.bannerInk} />
      <View style={styles.flex}>
        <Text style={[type.heading, { color: p.bannerInk }]}>
          Please renew credits
        </Text>
        <Text style={[type.bodySm, { color: p.bannerInk }]}>
          {tr(
            'You have used {used} MB of {limit} MB, so ads are shown. Renew credits to remove them.',
            { used: fmtMB(v.used), limit: fmtMB(v.limit) },
          )}
        </Text>
      </View>
    </View>
  );
}

/** "Renew credits": instantly, or after a rewarded video when App Center asks for one and a video unit is set. */
/**
 * "Renew credits" (app 1.4: renewCredits): a rewarded video when App Center asks for one — only a video
 * watched to the end renews. Shared by Settings, the Ads screen and the popups.
 */
export function useRenew() {
  const [busy, setBusy] = useState(false);
  const run = async (v: CreditsView): Promise<RenewResult | null> => {
    if (busy || !v.cfg) return null;
    setBusy(true);
    const r = await renewCredits().catch(() => 'error' as const);
    setBusy(false);
    // 1.5: Fileora's own pop-up in light / dark mode (was the phone's plain system dialog)
    if (r === 'ok')
      showRenewNotice(
        'ok',
        'Credits renewed',
        tr('You have {n} MB to use again.', {
          n: fmtMB(
            v.cfg.renew_full ? v.limit : Math.min(v.limit, v.left + v.renew),
          ),
        }),
      );
    else if (r === 'pending')
      showRenewNotice(
        'pending',
        'Almost done',
        tr('Google is confirming your video. Your credits update in a moment.'),
      );
    else if (r === 'closed')
      showRenewNotice(
        'closed',
        'Video not finished',
        tr('Credits are renewed only when the video is watched to the end. Please try again.'),
      );
    else if (r === 'noad')
      showRenewNotice(
        'noad',
        'No video right now',
        tr('There is no video to show at the moment. Please try again in a minute.'),
      );
    else
      showRenewNotice(
        'error',
        'Couldn’t renew',
        tr('Please check your internet connection and try again.'),
      );
    return r;
  };
  return { busy, run };
}

export function CreditsCard({ theme }: { theme: Theme }) {
  const v = useCredits();
  const { busy, run } = useRenew();
  if (!v.on) return null;
  const p = palette(theme);
  const fill = barColour(v);
  const low = v.atThreshold;
  const canRenew = v.used > 0 && !busy;
  return (
    <View style={styles.wrap}>
      <View
        style={[
          styles.card,
          glass(theme),
          low && { backgroundColor: p.lowBg, borderColor: p.lowLine },
        ]}
      >
        <View style={styles.top}>
          <Text style={[type.heading, { color: theme.ink }]}>Credits</Text>
          <View style={styles.badge}>
            <Text style={styles.badgeText} maxFontSizeMultiplier={1.3}>
              NEW
            </Text>
          </View>
        </View>
        <View style={styles.big}>
          <Text style={[styles.usable, { color: theme.ink }]}>
            {tr('{limit} MB usable', { limit: fmtMB(v.limit) })}
          </Text>
          <Text style={[type.bodySm, { color: low ? p.lowInk : theme.muted }]}>
            {tr('{left} MB left', { left: fmtMB(v.left) })}
          </Text>
        </View>
        <View
          style={[styles.track, { backgroundColor: p.track }]}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={tr('Credits used')}
          accessibilityValue={{
            min: 0,
            max: Math.round(v.limit),
            now: Math.round(Math.min(v.used, v.limit)),
            text: tr('{used} MB used of {limit} MB', {
              used: fmtMB(v.used),
              limit: fmtMB(v.limit),
            }),
          }}
        >
          <View
            style={[
              styles.fill,
              { width: `${v.share}%`, backgroundColor: fill },
            ]}
          />
          <View
            style={[
              styles.tick,
              { left: `${v.pct}%`, backgroundColor: p.tick },
            ]}
          />
        </View>
        <View style={styles.meta}>
          <Text style={[type.caption, { color: theme.muted }]}>
            {tr('{used} MB used', { used: fmtMB(v.used) })}
          </Text>
          <Text style={[type.caption, { color: theme.muted }]}>
            {tr('Ads start at {pct}%', { pct: v.pct })}
          </Text>
        </View>
        <PressableScale
          onPress={() => run(v)}
          disabled={!canRenew}
          accessibilityRole="button"
          accessibilityLabel={tr('Renew credits')}
          accessibilityHint={tr('Adds {n} MB to your credits', {
            n: fmtMB(v.renew),
          })}
          accessibilityState={{ disabled: !canRenew, busy }}
          style={[styles.btn, !canRenew && styles.btnOff]}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.btnText}>Renew credits</Text>
          )}
        </PressableScale>
      </View>
      <Text style={[type.caption, styles.note, { color: theme.muted }]}>
        {tr(
          'Credits count the size of the files you process. From {pct}% ({mb} MB) ads are shown until you renew.',
          { pct: v.pct, mb: fmtMB(v.threshold) },
        )}
        {v.cfg?.reset && v.cfg.reset !== 'never'
          ? ' ' + tr(RESET_NOTE[v.cfg.reset])
          : ''}
        {v.cfg?.lock.on
          ? ' ' + tr('At 100%, the tools wait until you renew.')
          : ''}
        {v.cfg?.renew_method === 'reward'
          ? ' ' +
            tr(
              'Renewing plays a short video; only a video watched to the end renews.',
            )
          : ''}
      </Text>
    </View>
  );
}

const RESET_NOTE: Record<string, string> = {
  daily: 'Credits reset every day.',
  weekly: 'Credits reset every Monday.',
  monthly: 'Credits reset on the 1st of every month.',
};

export function CreditsAdBox({ theme }: { theme: Theme }) {
  const v = useCredits();
  if (!v.on || !v.atThreshold || !v.cfg?.show_adbox) return null;
  const p = palette(theme);
  const house = v.cfg?.house ?? null;
  return (
    <View style={[styles.adBox, { borderColor: p.adLine }]}>
      <View style={styles.adHead}>
        <View style={styles.adTag}>
          <Text style={styles.adTagText} maxFontSizeMultiplier={1.3}>
            AD
          </Text>
        </View>
        <Text style={[type.bodySm, styles.flex, { color: theme.ink2 }]}>
          Renew credits to remove ads
        </Text>
      </View>
      {house ? (
        <PressableScale
          onPress={() => Linking.openURL(house.url).catch(() => {})}
          accessibilityRole="link"
          accessibilityLabel={`${house.title}. ${house.cta}`}
          style={styles.house}
        >
          <View style={styles.flex}>
            <Text style={[type.heading, { color: theme.ink }]} noTranslate>
              {house.title}
            </Text>
            {house.text ? (
              <Text style={[type.bodySm, { color: theme.muted }]} noTranslate>
                {house.text}
              </Text>
            ) : null}
          </View>
          <View style={[styles.houseBtn, { borderColor: theme.line }]}>
            <Text style={[type.caption, { color: theme.ink }]} noTranslate>
              {house.cta}
            </Text>
          </View>
        </PressableScale>
      ) : (
        <AdBanner
          placement="tool_banner"
          theme={theme}
          style={styles.adBanner}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { gap: 8 },
  banner: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
  },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 10 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: {
    backgroundColor: '#1F3D6E',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  big: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  usable: { fontSize: 20, fontWeight: '700' },
  track: { height: 8, borderRadius: 999, justifyContent: 'center' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999 },
  tick: {
    position: 'absolute',
    top: -3,
    bottom: -3,
    width: 2,
    marginLeft: -1,
    borderRadius: 1,
  },
  meta: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  btn: {
    backgroundColor: BLUE,
    minHeight: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 16,
    marginTop: 4,
  },
  btnOff: { opacity: 0.55 },
  btnText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  note: { paddingHorizontal: 4 },
  adBox: {
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  adHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  adTag: {
    backgroundColor: AMBER,
    borderRadius: 4,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  adTagText: { color: '#1D2327', fontSize: 11, fontWeight: '800' },
  house: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  houseBtn: {
    minHeight: 44,
    minWidth: 64,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adBanner: { borderTopWidth: 0, backgroundColor: 'transparent' },
});
