/**
 * app 1.4 — Credits popups (App Center → Credits → Popups, plugin 2.30+):
 *
 *  CreditsLock: "Credits used up". No close or skip button. With "Every tool" every tool screen is
 *               covered (Home, Files, Settings and saved results stay open; the Back button leaves
 *               the tool); with "The whole app" everything waits. Only renewing removes it — and with
 *               the rewarded video, only a video watched to the end renews.
 *  CreditsWarn: "Credits running low", from App Center's % and as often as App Center says. It can be
 *               closed ("Later").
 *
 * Titles, texts, button label, button colour and glass/solid look come from App Center; without
 * them the app's own translated texts are used.
 */
import React, { useEffect, useState } from 'react';
import {
  BackHandler,
  Modal,
  StyleSheet,
  View,
  ActivityIndicator,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../i18n/Text';
import PressableScale from '../components/PressableScale';
import { tr } from '../i18n/i18n';
import { glass, Theme } from '../theme';
import { type } from '../typography';
import { textOn } from '../festival/colour';
import { navigationRef } from '../navigation/types';
import {
  fillCredits,
  fmtMB,
  lockCovers,
  useCredits,
  useCreditsRoute,
  useWarnDue,
  warnShown,
  CreditsView,
} from './credits';
import { useRenew } from './CreditsCard';

function Badge({ color, kind }: { color: string; kind: 'lock' | 'low' }) {
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: color + '22', borderColor: color + '55' },
      ]}
    >
      <Svg
        width={30}
        height={30}
        viewBox="0 0 24 24"
        accessibilityElementsHidden
        importantForAccessibility="no"
      >
        {kind === 'lock' ? (
          <Path
            fill={color}
            d="M12 2a5 5 0 0 0-5 5v3H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-1V7a5 5 0 0 0-5-5zm-3 8V7a3 3 0 1 1 6 0v3H9zm3 3.5a1.5 1.5 0 0 1 .75 2.8V18h-1.5v-1.7A1.5 1.5 0 0 1 12 13.5z"
          />
        ) : (
          <Path
            fill={color}
            d="M12 2 1 21h22L12 2zm1 15h-2v-2h2v2zm0-4h-2V9h2v4z"
          />
        )}
      </Svg>
    </View>
  );
}

function Meter({
  v,
  theme,
  color,
}: {
  v: CreditsView;
  theme: Theme;
  color: string;
}) {
  return (
    <View style={styles.meterWrap}>
      <View
        style={[
          styles.track,
          { backgroundColor: theme.dark ? '#2C3340' : '#E3E6EB' },
        ]}
      >
        <View
          style={[
            styles.fill,
            { width: `${v.share}%`, backgroundColor: color },
          ]}
        />
      </View>
      <View style={styles.meterText}>
        <Text style={[type.caption, { color: theme.muted }]}>
          {tr('{used} MB used', { used: fmtMB(v.used) })}
        </Text>
        <Text style={[type.caption, { color: theme.muted }]}>
          {tr('{left} MB left', { left: fmtMB(v.left) })}
        </Text>
      </View>
    </View>
  );
}

function Card({
  theme,
  v,
  children,
}: {
  theme: Theme;
  v: CreditsView;
  children: React.ReactNode;
}) {
  const solid = v.cfg?.popup.style === 'solid';
  return (
    <View
      style={[
        styles.card,
        glass(theme, 24),
        {
          backgroundColor: solid
            ? theme.card
            : theme.dark
            ? 'rgba(14,30,54,0.92)'
            : 'rgba(255,255,255,0.9)',
        },
      ]}
    >
      {children}
    </View>
  );
}

function PrimaryButton({
  v,
  label,
  busy,
  onPress,
}: {
  v: CreditsView;
  label: string;
  busy: boolean;
  onPress: () => void;
}) {
  const accent = v.cfg?.popup.accent || '#2A63C9';
  return (
    <PressableScale
      onPress={busy ? undefined : onPress}
      disabled={busy}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      style={[styles.primary, { backgroundColor: accent }]}
    >
      {busy ? (
        <ActivityIndicator color={textOn(accent)} />
      ) : (
        <Text
          style={[styles.primaryText, { color: textOn(accent) }]}
          noTranslate
        >
          {label}
        </Text>
      )}
    </PressableScale>
  );
}

function renewLabel(v: CreditsView, own: string | null) {
  if (own) return own;
  return v.cfg?.renew_method === 'reward'
    ? tr('Watch video & renew')
    : tr('Renew credits');
}

/** Always mounted (App.tsx); covers tools or the whole app while the credits are used up. */
export function CreditsLock({ theme }: { theme: Theme }) {
  const v = useCredits();
  const route = useCreditsRoute();
  const insets = useSafeAreaInsets();
  const { busy, run } = useRenew();
  const show = lockCovers(v, route);
  const whole = v.cfg?.lock.scope === 'app';

  useEffect(() => {
    if (!show || !whole) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true); // the whole app waits
    return () => sub.remove();
  }, [show, whole]);

  if (!show || !v.cfg) return null;
  const l = v.cfg.lock;
  const title = l.title
    ? fillCredits(l.title, v)
    : tr('Your credits are used up');
  const text = l.text
    ? fillCredits(l.text, v)
    : tr(
        'You have used all {limit} MB. Renew your credits to use the tools again.',
        { limit: fmtMB(v.limit) },
      );
  const back = () => {
    if (navigationRef.isReady()) {
      if (navigationRef.canGoBack()) navigationRef.goBack();
      else navigationRef.navigate('Tabs', { screen: 'Home' });
    }
  };
  return (
    <View
      style={[
        styles.cover,
        {
          paddingTop: insets.top + 24,
          paddingBottom: insets.bottom + 24,
          backgroundColor: theme.dark
            ? 'rgba(2,8,18,0.72)'
            : 'rgba(6,24,52,0.45)',
        },
      ]}
      accessibilityViewIsModal
      importantForAccessibility="yes"
    >
      <Card theme={theme} v={v}>
        <Badge color={theme.danger} kind="lock" />
        <Text
          style={[type.section, styles.center, { color: theme.ink }]}
          accessibilityRole="header"
          noTranslate={!!l.title}
        >
          {title}
        </Text>
        <Text
          style={[type.body, styles.center, { color: theme.ink2 }]}
          noTranslate={!!l.text}
        >
          {text}
        </Text>
        <Meter v={v} theme={theme} color="#E5484D" />
        <PrimaryButton
          v={v}
          label={renewLabel(v, l.btn)}
          busy={busy}
          onPress={() => run(v)}
        />
        {v.cfg.renew_method === 'reward' ? (
          <Text style={[type.caption, styles.center, { color: theme.muted }]}>
            Only a video watched to the end renews your credits.
          </Text>
        ) : null}
        {!whole ? (
          <PressableScale
            onPress={back}
            accessibilityRole="button"
            accessibilityLabel={tr('Back')}
            style={styles.secondary}
          >
            <Text style={[type.heading, { color: theme.link }]}>Back</Text>
          </PressableScale>
        ) : null}
      </Card>
    </View>
  );
}

/** "Credits running low": shown once when due (App Center decides how often); people can close it. */
export function CreditsWarn({
  theme,
  ready,
}: {
  theme: Theme;
  ready: boolean;
}) {
  const v = useCredits();
  const route = useCreditsRoute();
  const due = useWarnDue(v);
  const { busy, run } = useRenew();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (ready && due && !open && !lockCovers(v, route)) {
      const t = setTimeout(() => {
        setOpen(true);
        warnShown();
      }, 1200); // after the screen has settled
      return () => clearTimeout(t);
    }
  }, [ready, due, open, v, route]);

  if (!open || !v.cfg) return null;
  const w = v.cfg.warn;
  const close = () => setOpen(false);
  return (
    <Modal
      transparent
      animationType="fade"
      visible
      onRequestClose={close}
      statusBarTranslucent
    >
      <View
        style={[
          styles.cover,
          {
            backgroundColor: theme.dark
              ? 'rgba(2,8,18,0.6)'
              : 'rgba(6,24,52,0.35)',
          },
        ]}
      >
        <Card theme={theme} v={v}>
          <Badge color={theme.dark ? '#F5C451' : '#B26A00'} kind="low" />
          <Text
            style={[type.section, styles.center, { color: theme.ink }]}
            accessibilityRole="header"
            noTranslate={!!w.title}
          >
            {w.title
              ? fillCredits(w.title, v)
              : tr('Your credits are running low')}
          </Text>
          <Text
            style={[type.body, styles.center, { color: theme.ink2 }]}
            noTranslate={!!w.text}
          >
            {w.text
              ? fillCredits(w.text, v)
              : tr(
                  'You have {left} MB of {limit} MB left. Renew now to keep using the tools without a break.',
                  { left: fmtMB(v.left), limit: fmtMB(v.limit) },
                )}
          </Text>
          <Meter v={v} theme={theme} color="#F2B33D" />
          <PrimaryButton
            v={v}
            label={renewLabel(v, w.btn)}
            busy={busy}
            onPress={async () => {
              const r = await run(v);
              if (r === 'ok' || r === 'pending') close();
            }}
          />
          <PressableScale
            onPress={close}
            accessibilityRole="button"
            accessibilityLabel={tr('Later')}
            style={styles.secondary}
          >
            <Text style={[type.heading, { color: theme.link }]}>Later</Text>
          </PressableScale>
        </Card>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  cover: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    zIndex: 50,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    padding: 22,
    gap: 12,
    alignItems: 'stretch',
  },
  center: { textAlign: 'center' },
  badge: {
    alignSelf: 'center',
    width: 60,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  meterWrap: { gap: 6, marginTop: 4 },
  track: { height: 8, borderRadius: 999, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999 },
  meterText: { flexDirection: 'row', justifyContent: 'space-between' },
  primary: {
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 6,
  },
  primaryText: { fontSize: 16, fontWeight: '700' },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
