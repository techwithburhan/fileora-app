/**
 * app 1.5 — the look of the credits pop-ups (used up, running low, and the renew results that were
 * the phone's plain system dialogs before): a card that follows the phone's mode — white in light
 * mode, near-black in dark mode — a round badge with softly pulsing rings, and a rounded meter.
 * Only opacity and transforms are animated; all of it stands still with reduced motion.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View, ViewStyle } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withRepeat, withTiming } from 'react-native-reanimated';
import Text from '../i18n/Text';
import Icon, { IconName } from '../components/Icon';
import { tr } from '../i18n/i18n';
import { Theme } from '../theme';
import { type } from '../typography';

/** Card colours for the pop-ups: light = white, dark = near-black (not the app's navy). */
export function popColors(theme: Theme, see = false) {
  return {
    bg: theme.dark ? (see ? 'rgba(18,20,23,0.95)' : '#121417') : see ? 'rgba(255,255,255,0.96)' : '#FFFFFF',
    line: theme.dark ? 'rgba(255,255,255,0.10)' : 'rgba(4,51,107,0.10)',
    sub: theme.dark ? 'rgba(255,255,255,0.06)' : 'rgba(4,51,107,0.05)',
    track: theme.dark ? 'rgba(255,255,255,0.12)' : 'rgba(4,51,107,0.10)',
    shade: theme.dark ? 'rgba(0,0,0,0.66)' : 'rgba(3,18,38,0.46)',
  };
}

export function PopCard({ theme, see, style, children }: { theme: Theme; see?: boolean; style?: ViewStyle; children: React.ReactNode }) {
  const c = popColors(theme, see);
  // Android draws an elevation shadow grey through a see-through card: only the solid card has one
  return <View style={[styles.card, { backgroundColor: c.bg, borderColor: c.line }, see ? styles.noElev : null, style]}>{children}</View>;
}

function Ring({ color, delay, reduced }: { color: string; delay: number; reduced: boolean }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (reduced) return;
    t.value = withDelay(delay, withRepeat(withTiming(1, { duration: 1800, easing: Easing.out(Easing.quad) }), -1));
  }, [t, delay, reduced]);
  const s = useAnimatedStyle(() => ({ opacity: reduced ? 0.25 : 0.45 * (1 - t.value), transform: [{ scale: 1 + t.value * 0.5 }] }));
  return <Animated.View style={[styles.ring, { borderColor: color }, s]} />;
}

/** The round picture at the top of a pop-up: an icon in a tinted circle with two pulsing rings. */
export function PopBadge({ color, icon }: { color: string; icon: IconName }) {
  const reduced = useReducedMotion();
  const pop = useSharedValue(reduced ? 1 : 0.6);
  useEffect(() => {
    if (!reduced) pop.value = withTiming(1, { duration: 420, easing: Easing.out(Easing.back(1.6)) });
  }, [pop, reduced]);
  const s = useAnimatedStyle(() => ({ transform: [{ scale: pop.value }] }));
  return (
    <View style={styles.badgeWrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Ring color={color} delay={0} reduced={reduced} />
      <Ring color={color} delay={900} reduced={reduced} />
      <Animated.View style={[styles.badge, { backgroundColor: color + '22', borderColor: color + '55' }, s]}>
        <View style={[styles.badgeCore, { backgroundColor: color }]}>
          <Icon name={icon} size={24} color="#FFFFFF" width={2.4} />
        </View>
      </Animated.View>
    </View>
  );
}

/** Used / left, as a rounded bar that fills on show. */
export function PopMeter({ share, used, left, color, theme }: { share: number; used: string; left: string; color: string; theme: Theme }) {
  const reduced = useReducedMotion();
  const w = useSharedValue(reduced ? share : 0);
  useEffect(() => {
    w.value = reduced ? share : withTiming(share, { duration: 700, easing: Easing.out(Easing.cubic) });
  }, [w, share, reduced]);
  const fill = useAnimatedStyle(() => ({ width: `${Math.max(3, Math.min(100, w.value))}%` }));
  const c = popColors(theme);
  return (
    <View style={[styles.meter, { backgroundColor: c.sub }]}>
      <View style={[styles.track, { backgroundColor: c.track }]}>
        <Animated.View style={[styles.fill, { backgroundColor: color }, fill]} />
      </View>
      <View style={styles.meterText}>
        <Text style={[type.caption, { color: theme.muted }]}>{tr('{used} MB used', { used })}</Text>
        <Text style={[type.caption, { color: theme.ink }]}>{tr('{left} MB left', { left })}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    width: '100%',
    maxWidth: 400,
    borderRadius: 26,
    borderWidth: 1,
    padding: 22,
    gap: 12,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
    elevation: 14,
  },
  noElev: { elevation: 0 },
  badgeWrap: { alignSelf: 'center', width: 96, height: 96, alignItems: 'center', justifyContent: 'center', marginBottom: 2 },
  ring: { position: 'absolute', width: 72, height: 72, borderRadius: 36, borderWidth: 2 },
  badge: { width: 72, height: 72, borderRadius: 36, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  badgeCore: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  meter: { borderRadius: 16, padding: 12, gap: 8 },
  track: { height: 10, borderRadius: 999, overflow: 'hidden' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999 },
  meterText: { flexDirection: 'row', justifyContent: 'space-between' },
});
