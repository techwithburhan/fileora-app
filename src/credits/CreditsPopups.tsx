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
  StyleSheet,
  View,
  ActivityIndicator,
} from 'react-native';
import Animated, { Easing, FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../i18n/Text';
import PressableScale from '../components/PressableScale';
import { tr } from '../i18n/i18n';
import { Theme } from '../theme';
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
import { PopBadge, PopCard, PopMeter, popColors } from './PopupArt';
import Icon from '../components/Icon';

/* app 1.5: the card, badge and meter come from PopupArt — white in light mode, near-black in dark
   mode, with softly pulsing rings (was a navy glass card with flat Android-style icons). */
function Meter({ v, theme, color }: { v: CreditsView; theme: Theme; color: string }) {
  return <PopMeter share={v.share} used={fmtMB(v.used)} left={fmtMB(v.left)} color={color} theme={theme} />;
}

function Card({ theme, v, children }: { theme: Theme; v: CreditsView; children: React.ReactNode }) {
  // App Center's "Glass" look keeps a hint of see-through; "Solid" is fully opaque
  return (
    <Animated.View entering={FadeInDown.duration(300).easing(Easing.out(Easing.cubic))} style={styles.cardWrap}>
      <PopCard theme={theme} see={v.cfg?.popup.style !== 'solid'}>
        {children}
      </PopCard>
    </Animated.View>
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
        <View style={styles.primaryRow}>
          <Icon name="refresh" size={18} color={textOn(accent)} width={2.4} />
          <Text
            style={[styles.primaryText, { color: textOn(accent) }]}
            noTranslate
          >
            {label}
          </Text>
        </View>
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
          backgroundColor: popColors(theme).shade,
        },
      ]}
      accessibilityViewIsModal
      importantForAccessibility="yes"
    >
      <Card theme={theme} v={v}>
        <PopBadge color={theme.dark ? '#FF8A8D' : '#D92D20'} icon="lock" />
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
        <Meter v={v} theme={theme} color={theme.dark ? '#FF8A8D' : '#E5484D'} />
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
  useEffect(() => {
    if (!open) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setOpen(false);
      return true;
    });
    return () => sub.remove();
  }, [open]);

  if (!open || !v.cfg) return null;
  const w = v.cfg.warn;
  const close = () => setOpen(false);
  return (
    // 1.5: a view over the app instead of a separate window, so the renew result shows on top of it
    <Animated.View
      entering={FadeIn.duration(200)}
      style={[styles.cover, { backgroundColor: popColors(theme).shade }]}
      accessibilityViewIsModal
    >
      <Card theme={theme} v={v}>
        <PopBadge color={theme.dark ? '#F5C451' : '#B26A00'} icon="clock" />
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
        <Meter v={v} theme={theme} color={theme.dark ? '#F5C451' : '#F2B33D'} />
        <PrimaryButton
          v={v}
          label={renewLabel(v, w.btn)}
          busy={busy}
          onPress={async () => {
            const r = await run(v);
            if (r) close(); // the result pop-up says what happened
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
    </Animated.View>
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
    elevation: 50,
  },
  cardWrap: { width: '100%', alignItems: 'center' },
  center: { textAlign: 'center' },
  primary: {
    minHeight: 50,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    marginTop: 6,
  },
  primaryRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  primaryText: { fontSize: 16, fontWeight: '700' },
  secondary: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
