/**
 * app 1.5 — the answer after "Renew credits" (renewed, confirming, video not finished, no video,
 * couldn't renew) as Fileora's own pop-up in the phone's light or dark mode, instead of the phone's
 * plain system dialog. Mounted once in App.tsx; useRenew() calls showRenewNotice().
 */
import React, { useEffect, useSyncExternalStore } from 'react';
import { BackHandler, StyleSheet } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, ZoomIn } from 'react-native-reanimated';
import Text from '../i18n/Text';
import PressableScale from '../components/PressableScale';
import { IconName } from '../components/Icon';
import { tr } from '../i18n/i18n';
import { Theme } from '../theme';
import { type } from '../typography';
import { PopBadge, PopCard, popColors } from './PopupArt';

export type NoticeKind = 'ok' | 'pending' | 'closed' | 'noad' | 'error';
type Notice = { kind: NoticeKind; title: string; text: string; id: number } | null;

let current: Notice = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

export function showRenewNotice(kind: NoticeKind, title: string, text: string) {
  current = { kind, title, text, id: Date.now() };
  emit();
}
function hide() {
  current = null;
  emit();
}

const LOOK: Record<NoticeKind, { icon: IconName; light: string; dark: string }> = {
  ok: { icon: 'check', light: '#129A57', dark: '#3CC680' },
  pending: { icon: 'clock', light: '#0062E3', dark: '#6AA8FF' },
  closed: { icon: 'refresh', light: '#B26A00', dark: '#F5C451' },
  noad: { icon: 'info', light: '#B26A00', dark: '#F5C451' },
  error: { icon: 'close', light: '#C42B31', dark: '#FF8A8D' },
};

export default function RenewNotice({ theme }: { theme: Theme }) {
  const n = useSyncExternalStore(
    l => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => current,
  );
  useEffect(() => {
    if (!n) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      hide();
      return true;
    });
    // a success closes by itself after a few seconds
    const t = n.kind === 'ok' ? setTimeout(hide, 4500) : null;
    return () => {
      sub.remove();
      if (t) clearTimeout(t);
    };
  }, [n]);
  if (!n) return null;
  const look = LOOK[n.kind];
  const color = theme.dark ? look.dark : look.light;
  return (
    <Animated.View
      key={n.id}
      entering={FadeIn.duration(180)}
      exiting={FadeOut.duration(160)}
      style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: popColors(theme).shade }]}
      accessibilityViewIsModal>
      <Animated.View entering={ZoomIn.duration(260).easing(Easing.out(Easing.cubic))} style={styles.wrap}>
        <PopCard theme={theme}>
          <PopBadge color={color} icon={look.icon} />
          <Text style={[type.section, styles.center, { color: theme.ink }]} accessibilityRole="header" accessibilityLiveRegion="polite">
            {n.title}
          </Text>
          <Text noTranslate style={[type.body, styles.center, { color: theme.ink2 }]}>
            {n.text}
          </Text>
          <PressableScale onPress={hide} accessibilityRole="button" accessibilityLabel={tr('OK')} style={[styles.btn, { backgroundColor: n.kind === 'ok' ? color : theme.dark ? 'rgba(255,255,255,0.10)' : 'rgba(4,51,107,0.07)' }]}>
            <Text style={[type.button, { color: n.kind === 'ok' ? (theme.dark ? '#03213F' : '#FFFFFF') : theme.ink }]}>OK</Text>
          </PressableScale>
        </PopCard>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  cover: { zIndex: 80, elevation: 80, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 },
  wrap: { width: '100%', alignItems: 'center' },
  center: { textAlign: 'center' },
  btn: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
});
