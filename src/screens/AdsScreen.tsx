/**
 * app 1.4 — Settings → Ads & credits: whether ads are on, the credits left, and how ads and renewing
 * credits fit together. Every number comes from App Center (Ads and Credits); nothing is hard-coded.
 */
import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../i18n/Text';
import StackHeader from '../components/StackHeader';
import Backdrop from '../components/Backdrop';
import Icon, { IconName } from '../components/Icon';
import { glass, Theme } from '../theme';
import { type } from '../typography';
import { tr } from '../i18n/i18n';
import { useRemote } from '../remote/remote';
import { adsShowing, useAdFreeUntil } from '../ads/ads';
import { CreditsCard } from '../credits/CreditsCard';
import { fmtMB, useCredits } from '../credits/credits';

function Line({
  theme,
  icon,
  text,
}: {
  theme: Theme;
  icon: IconName;
  text: string;
}) {
  return (
    <View style={styles.line}>
      <Icon name={icon} size={18} color={theme.accentInk} />
      <Text
        style={[type.bodySm, styles.flex, { color: theme.ink2 }]}
        noTranslate
      >
        {text}
      </Text>
    </View>
  );
}

export default function AdsScreen({ theme }: { theme: Theme }) {
  const nav = useNavigation();
  const insets = useSafeAreaInsets();
  const ads = useRemote(s => s.config?.ads);
  const adFree = useAdFreeUntil();
  const v = useCredits();
  const on = adsShowing();
  const status = on
    ? tr('Ads are on')
    : adFree
    ? tr('No ads right now (ad-free hours)')
    : ads?.on
    ? tr('Ads are on, but none are set up for this phone yet')
    : tr('Ads are off');

  const how: { icon: IconName; text: string }[] = [];
  if (v.on && v.cfg) {
    const c = v.cfg;
    how.push({
      icon: 'check',
      text:
        tr('You can use {limit} MB of files.', { limit: fmtMB(v.limit) }) +
        (c.reset !== 'never'
          ? ' ' +
            tr(
              c.reset === 'daily'
                ? 'It starts again every day.'
                : c.reset === 'weekly'
                ? 'It starts again every Monday.'
                : 'It starts again on the 1st of every month.',
            )
          : ''),
    });
    how.push({
      icon: 'info',
      text: tr(
        'From {pct}% ({mb} MB) ads are shown in Settings until you renew.',
        { pct: v.pct, mb: fmtMB(v.threshold) },
      ),
    });
    if (c.warn.on)
      how.push({
        icon: 'bell',
        text: tr(
          'At {pct}% you get a reminder that your credits are running low.',
          { pct: c.warn.pct },
        ),
      });
    if (c.lock.on)
      how.push({
        icon: 'lock',
        text:
          c.lock.scope === 'app'
            ? tr('At 100% the app waits until you renew.')
            : tr(
                'At 100% the tools wait until you renew. Your files and saved results stay open.',
              ),
      });
    how.push({
      icon: 'refresh',
      text:
        c.renew_method === 'reward'
          ? tr(
              'Renew: watch one short video to the end and get {n} MB again. A video closed early renews nothing.',
              { n: fmtMB(c.renew_full ? v.limit : c.renew_mb) },
            )
          : tr('Renew: one tap gives you {n} MB again.', {
              n: fmtMB(c.renew_full ? v.limit : c.renew_mb),
            }),
    });
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <StackHeader
        title="Ads & credits"
        theme={theme}
        onBack={() => nav.goBack()}
      />
      <ScrollView
        contentContainerStyle={[
          styles.body,
          { paddingBottom: insets.bottom + 32 },
        ]}
      >
        <View
          style={[styles.card, glass(theme, 18)]}
          accessible
          accessibilityLabel={`${tr('Ads')}: ${status}`}
        >
          <View style={styles.row}>
            <View
              style={[
                styles.dot,
                { backgroundColor: on ? theme.accent : theme.muted },
              ]}
            />
            <Text style={[type.heading, styles.flex, { color: theme.ink }]}>
              Ads
            </Text>
            <Text
              style={[
                type.bodySm,
                { color: on ? theme.accentInk : theme.muted },
              ]}
              noTranslate
            >
              {on ? tr('On') : tr('Off')}
            </Text>
          </View>
          <Text style={[type.bodySm, { color: theme.muted }]} noTranslate>
            {status}
          </Text>
          <Text style={[type.caption, { color: theme.muted }]}>
            Ads keep every Fileora tool free, with no sign-up. Your files are
            never used for ads.
          </Text>
        </View>

        {v.on ? (
          <>
            <CreditsCard theme={theme} />
            <View style={[styles.card, glass(theme, 18)]}>
              <Text
                style={[type.heading, { color: theme.ink }]}
                accessibilityRole="header"
              >
                How ads and credits work
              </Text>
              {how.map((h, i) => (
                <Line key={i} theme={theme} icon={h.icon} text={h.text} />
              ))}
            </View>
          </>
        ) : (
          <View style={[styles.card, glass(theme, 18)]}>
            <Text style={[type.heading, { color: theme.ink }]}>Credits</Text>
            <Text style={[type.bodySm, { color: theme.muted }]}>
              There is no credit limit right now: use the tools as much as you
              like.
            </Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: 16, gap: 14 },
  card: { padding: 16, gap: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  line: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
});
