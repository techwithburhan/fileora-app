/**
 * Settings: account, dark mode (kept on the phone between sessions), notifications and their
 * categories (App Center can lock any of them: then they are hidden), "Check notifications",
 * ads & privacy, anonymous usage, website pages (links can be changed in Fileora → App Center),
 * share the app, check for updates, and the footer with the Fileora logo, version and developer link.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { replayTour, tourConfig } from '../tour/tour';
import { AppState, Linking, Platform, ScrollView, Share, StyleSheet, Switch, Text as RNText, View } from 'react-native';
import Alert from '../i18n/Alert';
import Text from '../i18n/Text';

import { useNavigation } from '@react-navigation/native';
import { useHeaderScroll } from '../components/headerScroll';
import { Logo } from '../components/Brand';
import Icon, { IconName } from '../components/Icon';
import PressableScale from '../components/PressableScale';
import { ABOUT_SLUGS, CONTACT_SLUGS, DEVELOPER, PRIVACY_SLUGS, SHARE_URL, TERMS_SLUGS } from '../config';
import { DEFAULT_TEXT_SIZE, store, TEXT_SIZES, useStore } from '../store/store';
import { effectivePrefs, remote, settingCtl, SettingKey, shownLatest, TOPIC_LABELS, updateState, useRemote } from '../remote/remote';
import NotificationCheck from '../components/NotificationCheck';
import RewardSheet, { untilText } from '../ads/RewardSheet';
import { adsShowing, rewardHours, showPrivacyOptions, unitFor, useAdFreeUntil, usePrivacyOptions } from '../ads/ads';
import {
  disableNotifications,
  enableNotifications,
  openLink,
  openNotificationSettings,
  openSystemSettings,
  permission,
  pushAvailable,
  resetNotifications,
  syncTopics,
} from '../remote/push';
import { telemetry } from '../remote/telemetry';
import { setAnalyticsEnabled } from '../analytics';
import { glass, Theme } from '../theme';
import { type } from '../typography';
import { APP_VERSION } from '../version';
import Appear from '../components/Appear';
import { langInfo, tr } from '../i18n/i18n';
import { openLanguageSheet } from '../i18n/LanguageSheet';
import { CreditsAdBox, CreditsBanner, CreditsCard } from '../credits/CreditsCard';
import { fmtMB, useCredits } from '../credits/credits';
import SocialLinks from '../components/SocialLinks';
import Backdrop from '../components/Backdrop';

type Row = { key: string; icon: IconName; label: string; sub?: string; onPress?: () => void; right?: React.ReactNode; external?: boolean; dim?: boolean };

export default function SettingsScreen({ theme }: { theme: Theme }) {
  useHeaderScroll();
  const nav = useNavigation();
  const pref = useStore(s => s.theme);
  const textSize = useStore(s => s.textSize) || DEFAULT_TEXT_SIZE;
  const config = useRemote(s => s.config);
  const credits = useCredits();
  const tourOn = useRemote(st => st.config?.tour?.on ?? true) && tourConfig().steps.length > 0;
  const prefs = useRemote(s => s.prefs);
  const [perm, setPerm] = useState<'granted' | 'denied' | null>(null);
  const [checkOpen, setCheckOpen] = useState(false);
  const [rewardOpen, setRewardOpen] = useState(false);
  const adFreeUntil = useAdFreeUntil();
  const privacyChoices = usePrivacyOptions();
  const check = useCallback(() => {
    permission().then(setPerm);
  }, []);
  useEffect(() => {
    check();
    const sub = AppState.addEventListener('change', st => {
      if (st === 'active') {
        check();
        syncTopics();
      }
    });
    return () => sub.remove();
  }, [check]);

  const links = config?.links;
  // A link set in App Center wins; otherwise the page is found on the website by its slug.
  const page = (title: string, slugs: string[], url?: string) => () => (url ? openLink(url, title) : nav.navigate('Web', { title, slugs }));
  const shareUrl = links?.share || SHARE_URL;
  const share = () =>
    Share.share({ title: 'Fileora', message: `${links?.share_text || 'Fileora: free PDF, image and file tools.'} ${shareUrl}` }).catch(() => {});

  // App Center → Notifications → Notification & Privacy settings: each one is Show (people change it),
  // Fixed (shown with a lock), Hidden or Disabled (greyed out, off). Changes arrive with the settings check.
  const eff = effectivePrefs(prefs);
  const celebrateOn = prefs.celebrate !== false;
  const mode = (k: SettingKey) => settingCtl(k).mode;
  const notifLocked = mode('notify') !== 'show';
  const notifOn = eff.notify && perm === 'granted';
  const blocked = eff.notify && perm === 'denied' && (prefs.askedAt > 0 || notifLocked);
  const setNotif = async (v: boolean) => {
    if (!v) {
      await disableNotifications();
      return;
    }
    const r = await enableNotifications();
    check();
    if (r === 'blocked')
      Alert.alert('Notifications are blocked', 'Allow notifications for Fileora in your phone’s settings, then come back.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open settings', onPress: openSystemSettings },
      ]);
  };
  const confirmReset = () =>
    Alert.alert('Reset notification settings?', 'Categories, quiet mode and privacy go back to their original settings, and Fileora gets a new anonymous notification ID.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Reset',
        style: 'destructive',
        onPress: () => {
          resetNotifications().then(() => {
            check();
            Alert.alert('Done', 'Notification settings were reset.');
          });
        },
      },
    ]);
  const offered = TOPIC_LABELS.filter(t => !config?.topics?.length || config.topics.includes(t.id));

  // app 1.2.2: installed vs latest version on its own screen (Settings → App updates)
  const upd = useRemote(st => st.config?.update);
  const updState = updateState(APP_VERSION, upd);
  const sw = (value: boolean, onChange: (v: boolean) => void, label: string, locked = false) => (
    <View style={styles.swWrap}>
      {locked && <Icon name="lock" size={15} color={theme.muted} />}
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={locked}
        trackColor={{ true: theme.accent, false: theme.line }}
        thumbColor="#fff"
        accessibilityLabel={locked ? tr('{name}, set by Fileora', { name: tr(label) }) : label}
      />
    </View>
  );
  /** A setting with an on/off switch, as App Center wants it: hidden, shown, fixed (lock) or disabled (greyed out). */
  const toggleRow = (k: SettingKey, row: Omit<Row, 'right'>, value: boolean, onChange: (v: boolean) => void): Row[] => {
    const m = mode(k);
    if (m === 'hide') return [];
    if (m === 'show') return [{ ...row, right: sw(value, onChange, row.label) }];
    if (m === 'fix') return [{ ...row, sub: `${row.sub ? tr(row.sub) + ' ' : ''}${tr('Set by Fileora.')}`, right: sw(value, () => {}, row.label, true) }];
    return [{ ...row, sub: 'Not available right now.', dim: true, right: sw(false, () => {}, row.label, true) }];
  };
  /** A button (Check notifications, Sound…, Reset): hidden, shown or disabled (greyed out). */
  const actionRow = (k: SettingKey, row: Row): Row[] => {
    const m = mode(k);
    if (m === 'hide') return [];
    if (m === 'disable') return [{ ...row, sub: 'Not available right now.', onPress: undefined, dim: true }];
    return [row];
  };

  const groups: { title: string; rows: Row[]; dimAll?: boolean }[] = [
    {
      title: 'Account',
      // 1.3: with Credits on, the plan line says when credits are almost used up
      rows: [
        {
          key: 'plan',
          icon: 'user',
          label: 'Free plan',
          sub: credits.on && credits.atThreshold ? 'Credits almost finished' : 'Currently free to use. No sign-in needed.',
        },
      ],
    },
    {
      title: 'Appearance',
      rows: [
        {
          key: 'lang',
          icon: 'globe',
          label: 'Language',
          sub: `${langInfo().native} · ${tr('Select application language')}`,
          onPress: openLanguageSheet,
        },
        // 1.2.7: bigger or smaller text everywhere in the app
        {
          key: 'textsize',
          icon: 'editor' as IconName,
          label: 'Text size',
          sub: TEXT_SIZE_LABEL[String(textSize)] ?? 'Normal',
          right: (
            <View style={styles.sizes} accessibilityRole="radiogroup" accessibilityLabel={tr('Text size')}>
              {TEXT_SIZES.map((k, i) => {
                const on = k === textSize;
                return (
                  <PressableScale
                    key={k}
                    onPress={() => store.setTextSize(k)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={tr(TEXT_SIZE_LABEL[String(k)])}
                    hitSlop={4}
                    style={[styles.sizeBtn, on ? { borderColor: theme.accent, backgroundColor: theme.accent + '1F' } : { borderColor: theme.line }]}>
                    <RNText allowFontScaling={false} style={[styles.sizeA, { fontSize: 12 + i * 3, color: on ? theme.accentInk : theme.ink2 }]}>A</RNText>
                  </PressableScale>
                );
              })}
            </View>
          ),
        },
        {
          key: 'dark',
          icon: 'moon',
          label: 'Dark mode',
          sub: pref === 'system' ? 'Following your phone’s setting' : 'Saved on this phone',
          right: (
            <Switch
              value={theme.dark}
              onValueChange={v => store.setTheme(v ? 'dark' : 'light')}
              trackColor={{ true: theme.accent, false: theme.line }}
              thumbColor="#fff"
              accessibilityLabel={tr('Dark mode')}
            />
          ),
        },
        {
          key: 'celebrate',
          icon: 'party',
          label: 'Celebration sound',
          sub: 'A short, quiet party-popper sound with the confetti when a file is ready',
          right: (
            <Switch
              value={celebrateOn}
              onValueChange={v => remote.setPrefs({ celebrate: v })}
              trackColor={{ true: theme.accent, false: theme.line }}
              thumbColor="#fff"
              accessibilityLabel={tr('Celebration sound')}
            />
          ),
        },
        ...(pref !== 'system'
          ? [{ key: 'sys', icon: 'phone' as IconName, label: 'Use phone setting', sub: 'Light or dark, like the rest of your phone', onPress: () => store.setTheme('system') }]
          : []),
      ],
    },
    // 1.2.5: App Center can hide the whole group or grey it out (notifsec); the choices stay as they are
    ...((Platform.OS === 'android' || Platform.OS === 'ios') && pushAvailable() && mode('notifsec') !== 'hide'
      ? [
          {
            title: 'Notifications & privacy',
            dimAll: mode('notifsec') === 'disable',
            rows: [
              ...(mode('notify') === 'hide' && !(eff.notify && !notifOn)
                ? []
                : mode('notify') === 'disable'
                  ? [{ key: 'notif', icon: 'bell' as IconName, label: 'Notifications', sub: 'Not available right now.', dim: true, right: sw(false, () => {}, 'Notifications', true) }]
                  : notifLocked
                    ? [
                        {
                          key: 'notif',
                          icon: 'bell' as IconName,
                          label: 'Notifications',
                          sub: !eff.notify
                            ? 'Switched off for this app. Set by Fileora.'
                            : notifOn
                              ? 'On: app updates, new tools and news. Set by Fileora.'
                              : 'Allow notifications for Fileora on this phone. Tap to allow.',
                          onPress: eff.notify && !notifOn ? () => (blocked ? openSystemSettings() : setNotif(true)) : undefined,
                          right: eff.notify && !notifOn ? undefined : sw(eff.notify, () => {}, 'Notifications', true),
                        },
                      ]
                    : [
                        {
                          key: 'notif',
                          icon: 'bell' as IconName,
                          label: 'Notifications',
                          sub: blocked ? 'Blocked in your phone’s settings. Tap to open them.' : notifOn ? 'On: app updates, new tools and news' : 'Off: no notifications from Fileora',
                          onPress: blocked ? openSystemSettings : undefined,
                          right: blocked ? undefined : sw(notifOn, setNotif, 'Notifications'),
                        },
                      ]),
              ...(notifOn
                ? [
                    ...toggleRow(
                      'quiet',
                      { key: 'quiet', icon: 'moon', label: 'Quiet notifications', sub: 'Hide pop-ups and sound: notifications arrive silently in the notification list' },
                      eff.quiet,
                      v => {
                        remote.choose({ quiet: v });
                        syncTopics();
                      },
                    ),
                    ...(Platform.OS === 'ios'
                      ? actionRow('private', {
                          key: 'private',
                          icon: 'lock',
                          label: 'Notification privacy',
                          sub: 'On iPhone: Settings → Notifications → Fileora → Show Previews → “When Unlocked” or “Never”',
                          onPress: () =>
                            Alert.alert('Notification privacy', 'iPhone decides what shows on the lock screen. Open Settings → Notifications → Fileora → Show Previews and choose “When Unlocked” or “Never”.', [
                              { text: 'Not now', style: 'cancel' },
                              { text: 'Open Settings', onPress: openSystemSettings },
                            ]),
                        })
                      : toggleRow(
                          'private',
                          { key: 'private', icon: 'lock', label: 'Notification privacy', sub: 'Nothing from Fileora on the lock screen: you see notifications after unlocking' },
                          eff.private,
                          v => {
                            remote.choose({ private: v });
                            syncTopics();
                          },
                        )),
                    ...offered.flatMap(t =>
                      toggleRow(t.id as SettingKey, { key: 'topic-' + t.id, icon: 'check', label: t.label }, eff.topics[t.id] !== false, v => {
                        remote.setTopic(t.id, v);
                        syncTopics();
                      }),
                    ),
                  ]
                : []),
              ...(eff.notify
                ? [
                    ...actionRow('check', {
                      key: 'check',
                      icon: 'pulse',
                      label: 'Check notifications',
                      sub: 'Not arriving, or no sound? See what to change on this phone, and send a test',
                      onPress: () => setCheckOpen(true),
                    }),
                    ...actionRow('sound', {
                      key: 'sound',
                      icon: 'settings',
                      label: 'Sound and more',
                      sub: Platform.OS === 'ios' ? 'iPhone settings for Fileora: sound, banners, lock screen' : 'Android’s notification settings for Fileora: sound, vibration, lock screen',
                      onPress: openNotificationSettings,
                    }),
                  ]
                : []),
              ...actionRow('reset', {
                key: 'reset',
                icon: 'refresh',
                label: 'Reset notification settings',
                sub: 'Back to the original choices, with a new anonymous notification ID',
                onPress: confirmReset,
              }),
            ],
          },
        ]
      : []),
    // App Center → Ads: when ads or credits are on. 1.4: "Ads & credits" opens the Ads screen
    ...(config?.ads?.on || credits.on
      ? [
          {
            title: 'Ads & privacy',
            rows: [
              {
                key: 'adsinfo',
                icon: 'info' as IconName,
                label: 'Ads & credits',
                sub: [adsShowing() ? tr('Ads are on') : tr('Ads are off'), credits.on ? tr('{left} MB of credits left', { left: fmtMB(credits.left) }) : ''].filter(Boolean).join(' · '),
                onPress: () => nav.navigate('Ads'),
              },
              ...(!config?.ads?.on ? [] : adFreeUntil
                ? [{ key: 'adfree', icon: 'clock' as IconName, label: 'No ads right now', sub: tr('Ad-free until {time}', { time: untilText(adFreeUntil) }) }]
                : unitFor('reward_adfree')
                  ? [
                      {
                        key: 'adfree',
                        icon: 'clock' as IconName,
                        label: tr('{n} hours without ads', { n: rewardHours() }),
                        sub: 'Watch one short video',
                        onPress: () => setRewardOpen(true),
                        right: (
                          <PressableScale onPress={() => setRewardOpen(true)} accessibilityRole="button" accessibilityLabel={tr('Watch a video for hours without ads')} style={[styles.pill, { backgroundColor: theme.accent }]}>
                            <Text style={[type.caption, { color: theme.onAccent }]}>Watch</Text>
                          </PressableScale>
                        ),
                      },
                    ]
                  : []),
              ...(privacyChoices && config?.ads?.on
                ? [{ key: 'adprivacy', icon: 'shield' as IconName, label: 'Privacy choices', sub: 'Choose how Google uses data for ads', onPress: () => showPrivacyOptions() }]
                : []),
              // 1.2.5: App Center can hide this row (the ads themselves don't change)
              ...(config?.ads?.on ? actionRow('adwhy', { key: 'adwhy', icon: 'info' as IconName, label: 'Why you see ads', sub: 'Ads keep every Fileora tool free, with no sign-up. Your files are never used for ads.' }) : []),
            ],
          },
        ]
      : []),
    {
      title: 'Privacy',
      rows: toggleRow(
        'usage',
        {
          key: 'usage',
          icon: 'pulse',
          label: 'Share anonymous usage',
          sub: 'Which tools are used and errors, with a random ID (also Firebase Analytics). No names, phone numbers or file names. Helps us fix problems.',
        },
        eff.usage,
        v => {
          remote.choose({ usage: v });
          setAnalyticsEnabled(v);
          if (!v) telemetry.clear();
        },
      ),
    },
    {
      title: 'More',
      rows: [
        // 1.5: the first-launch app tour, again (App Center → App Tour can switch it off)
        ...(tourOn
          ? [
              {
                key: 'tour',
                icon: 'info' as IconName,
                label: 'App tour',
                sub: 'See what each part of Fileora does',
                onPress: () => {
                  nav.navigate('Tabs', { screen: 'Home' });
                  replayTour();
                },
              },
            ]
          : []),
        { key: 'terms', icon: 'file', label: 'Terms & Conditions', onPress: page('Terms & Conditions', TERMS_SLUGS, links?.terms) },
        { key: 'privacy', icon: 'shield', label: 'Privacy Policy', onPress: page('Privacy Policy', PRIVACY_SLUGS, links?.privacy) },
        { key: 'about', icon: 'info', label: 'About', onPress: page('About', ABOUT_SLUGS) },
        { key: 'contact', icon: 'mail', label: 'Contact', onPress: page('Contact', CONTACT_SLUGS, links?.contact) },
        { key: 'share', icon: 'share', label: 'Share application', sub: 'WhatsApp, messages, email…', onPress: share },
        // 1.2.5: "Report a problem" (Fileora → Reports & Feedback on the website)
        ...(config?.report
          ? actionRow('report', { key: 'report', icon: 'mail', label: 'Report a problem', sub: 'Something not working? Tell the Fileora team', onPress: () => nav.navigate('Report', {}) })
          : []),
        {
          key: 'update',
          icon: updState === 'available' || updState === 'required' ? 'download' : 'refresh',
          label: 'App updates',
          sub:
            updState === 'available' || updState === 'required'
              ? tr('Update available: {v} (you have {have})', { v: shownLatest(upd) || upd?.min || '', have: APP_VERSION })
              : shownLatest(upd)
                ? tr('Installed {have} · Latest {v}', { have: APP_VERSION, v: shownLatest(upd) })
                : tr('Installed {have}', { have: APP_VERSION }),
          onPress: () => nav.navigate('Update'),
        },
      ],
    },
  ];

  let n = 0;
  // 1.2.5 notifsec "disable": the group is shown greyed out; nothing in it can be used
  const shown = groups
    .filter(g => g.rows.length > 0)
    .map(g => {
      if (!g.dimAll) return g;
      const off: Row = { key: 'notifsec-off', icon: 'info', label: 'Not available right now.', dim: true };
      const rows: Row[] = g.rows.map(r => ({ ...r, onPress: undefined, dim: true, right: r.right ? <View pointerEvents="none" style={styles.dim}>{r.right}</View> : undefined }));
      return { ...g, rows: [off, ...rows] };
    });
  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[type.title, { color: theme.ink }]} accessibilityRole="header">
          Settings
        </Text>
        <CreditsBanner theme={theme} />
        {shown.map(g => (
          <React.Fragment key={g.title}>
          <View style={styles.group}>
            <Text style={[type.overline, { color: theme.muted }]} accessibilityRole="header">
              {g.title.toUpperCase()}
            </Text>
            <View style={[styles.card, glass(theme)]}>
              {g.rows.map((r, i) => {
                const body = (
                  <>
                    <View style={[styles.icon, { backgroundColor: theme.accent + '1F' }]}>
                      <Icon name={r.icon} size={19} color={theme.accentInk} />
                    </View>
                    <View style={[styles.flex, r.dim && styles.dim]}>
                      <Text style={[type.heading, { color: theme.ink }]}>{r.label}</Text>
                      {r.sub ? <Text style={[type.bodySm, { color: theme.muted }]}>{r.sub}</Text> : null}
                    </View>
                    {r.right ?? (r.onPress ? <Icon name="chevron" size={18} color={theme.muted} /> : null)}
                  </>
                );
                const border = i > 0 ? { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.line } : null;
                return (
                  <Appear key={r.key} delay={40 + n++ * 30} duration={320}>
                    {r.onPress ? (
                      <PressableScale scaleTo={0.985} onPress={r.onPress} accessibilityRole="button" style={[styles.row, border]}>
                        {body}
                      </PressableScale>
                    ) : (
                      <View style={[styles.row, border]}>{body}</View>
                    )}
                  </Appear>
                );
              })}
            </View>
          </View>
          {g.title === 'Account' ? (
            <>
              <CreditsCard theme={theme} />
              <CreditsAdBox theme={theme} />
            </>
          ) : null}
          </React.Fragment>
        ))}

        <View style={styles.footer}>
          <Logo height={30} onDark={theme.dark} />
          <Text style={[type.caption, { color: theme.muted }]}>{tr('Version {v}', { v: APP_VERSION })}</Text>
          {/* 1.4: social profiles from App Center → Manage → Links (no app update needed to change them) */}
          <SocialLinks theme={theme} links={links?.social} />
          <Text
            style={[type.caption, { color: theme.muted }]}
            onPress={() => Linking.openURL(DEVELOPER.url)}
            accessibilityRole="link"
            accessibilityHint={tr('Opens www.techdeployers.com')}>
            Developed by <Text style={[styles.link, { color: theme.link }]}>{DEVELOPER.handle}</Text>
          </Text>
        </View>
      </ScrollView>
      <NotificationCheck visible={checkOpen} theme={theme} onClose={() => setCheckOpen(false)} />
      <RewardSheet visible={rewardOpen} theme={theme} onClose={() => setRewardOpen(false)} />
    </View>
  );
}

/** 1.2.7: names of the text sizes (Settings → Appearance → Text size) */
const TEXT_SIZE_LABEL: Record<string, string> = { '0.9': 'Small', '1': 'Normal', '1.15': 'Large', '1.3': 'Extra large' };

const styles = StyleSheet.create({
  sizes: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  sizeA: { fontWeight: '800' },
  sizeBtn: { width: 34, height: 34, borderRadius: 10, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  flex: { flex: 1 },
  content: { padding: 16, gap: 18, paddingBottom: 32 },
  group: { gap: 8 },
  card: { borderWidth: 1, borderRadius: 18, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 12, minHeight: 60 },
  icon: { width: 36, height: 36, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  footer: { alignItems: 'center', gap: 6, marginTop: 12, paddingVertical: 12 },
  link: { textDecorationLine: 'underline' },
  dim: { opacity: 0.5 },
  swWrap: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pill: { minHeight: 40, paddingHorizontal: 16, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
