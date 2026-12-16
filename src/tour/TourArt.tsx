/**
 * app 1.5: small pictures for tour steps whose feature isn't on screen (Credits, a festival when
 * none is running, a tab moved to the ☰ menu…). Drawn with views and the app's own icons, gently
 * animated (still when the phone asks for reduced motion), in light and dark mode.
 */
import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Text from '../i18n/Text';
import Icon, { IconName } from '../components/Icon';
import { catColor, Theme } from '../theme';
import { type } from '../typography';
import { fmtMB, CreditsView } from '../credits/credits';
import { TourStepKey } from './tour';

const ICON: Record<TourStepKey, IconName> = {
  credits: 'refresh',
  search: 'search',
  festival: 'party',
  categories: 'grid',
  scanner: 'scan',
  files: 'folder',
  alerts: 'bell',
  settings: 'settings',
};

function useLoop(ms: number) {
  const reduced = useReducedMotion();
  const t = useSharedValue(reduced ? 0.6 : 0);
  useEffect(() => {
    if (reduced) return;
    t.value = withRepeat(withSequence(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.cubic) }), withTiming(0, { duration: ms, easing: Easing.inOut(Easing.cubic) })), -1);
  }, [t, ms, reduced]);
  return t;
}

function Credits({ theme, credits }: { theme: Theme; credits: CreditsView }) {
  const t = useLoop(1400);
  const fill = useAnimatedStyle(() => ({ width: `${25 + t.value * 55}%` }));
  const glow = useAnimatedStyle(() => ({ transform: [{ scale: 1 + t.value * 0.04 }] }));
  const sub = theme.dark ? 'rgba(255,255,255,0.06)' : 'rgba(4,51,107,0.05)';
  return (
    <View style={[styles.mini, { backgroundColor: sub, borderColor: theme.dark ? 'rgba(255,255,255,0.08)' : 'rgba(4,51,107,0.08)' }]}>
      <View style={styles.miniTop}>
        <View style={[styles.free, { backgroundColor: theme.accent + '26' }]}>
          <Text style={[type.caption, { color: theme.accentInk }]}>Free</Text>
        </View>
        <Text style={[type.heading, styles.flex, { color: theme.ink }]}>Credits</Text>
        {credits.on ? (
          <Text noTranslate style={[type.caption, { color: theme.muted }]}>
            {fmtMB(credits.limit)} MB
          </Text>
        ) : null}
      </View>
      <View style={[styles.track, { backgroundColor: theme.dark ? 'rgba(255,255,255,0.10)' : 'rgba(4,51,107,0.10)' }]}>
        <Animated.View style={[styles.trackFill, { backgroundColor: theme.accent }, fill]} />
      </View>
      <Animated.View style={[styles.watch, { backgroundColor: theme.accent }, glow]}>
        <Icon name="refresh" size={15} color={theme.onAccent} width={2.4} />
        <Text style={[type.caption, { color: theme.onAccent }]}>Watch ad & renew</Text>
      </Animated.View>
    </View>
  );
}

function Categories({ theme }: { theme: Theme }) {
  const cats = ['pdf', 'image', 'converter', 'ai'] as const;
  return (
    <View style={styles.grid}>
      {cats.map(c => {
        const col = catColor(c, theme);
        return (
          <View key={c} style={[styles.tile, { backgroundColor: col + (theme.dark ? '2A' : '1A') }]}>
            <Icon name={c} size={20} color={col} />
          </View>
        );
      })}
    </View>
  );
}

function Search({ theme }: { theme: Theme }) {
  const t = useLoop(900);
  const caret = useAnimatedStyle(() => ({ opacity: t.value > 0.5 ? 1 : 0 }));
  return (
    <View style={[styles.search, { borderColor: theme.dark ? 'rgba(255,255,255,0.14)' : 'rgba(4,51,107,0.14)' }]}>
      <Icon name="search" size={18} color={theme.muted} />
      <Text style={[type.bodySm, { color: theme.ink2 }]}>Compress PDF</Text>
      <Animated.View style={[styles.caret, { backgroundColor: theme.accent }, caret]} />
    </View>
  );
}

function Badge({ step, theme }: { step: TourStepKey; theme: Theme }) {
  const t = useLoop(1600);
  const halo = useAnimatedStyle(() => ({ opacity: 0.5 - t.value * 0.35, transform: [{ scale: 1 + t.value * 0.25 }] }));
  const dots = step === 'festival' ? ['#F5A23A', '#E5484D', '#3A86FF'] : [];
  return (
    <View style={styles.badgeWrap}>
      <Animated.View style={[styles.halo, { backgroundColor: theme.accent + '33' }, halo]} />
      <View style={[styles.badge, { backgroundColor: theme.accent + (theme.dark ? '33' : '22') }]}>
        <Icon name={ICON[step]} size={30} color={theme.accentInk} width={2.1} />
      </View>
      {dots.map((c, n) => (
        <View key={c} style={[styles.confetti, { backgroundColor: c, left: 18 + n * 34, top: n === 1 ? 2 : 10 }]} />
      ))}
    </View>
  );
}

export default function TourArt({ step, theme, credits }: { step: TourStepKey; theme: Theme; credits: CreditsView }) {
  return (
    <View style={styles.wrap} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {step === 'credits' ? <Credits theme={theme} credits={credits} /> : step === 'categories' ? <Categories theme={theme} /> : step === 'search' ? <Search theme={theme} /> : <Badge step={step} theme={theme} />}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: 'center', paddingVertical: 6 },
  flex: { flex: 1 },
  mini: { alignSelf: 'stretch', borderWidth: 1, borderRadius: 16, padding: 12, gap: 10 },
  miniTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  free: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999 },
  track: { height: 8, borderRadius: 999, overflow: 'hidden' },
  trackFill: { position: 'absolute', left: 0, top: 0, bottom: 0, borderRadius: 999 },
  watch: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999 },
  grid: { width: 120, flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  tile: { width: 52, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  search: { alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, minHeight: 46 },
  caret: { width: 2, height: 18, borderRadius: 1 },
  badgeWrap: { width: 110, height: 76, alignItems: 'center', justifyContent: 'center' },
  halo: { position: 'absolute', width: 72, height: 72, borderRadius: 36 },
  badge: { width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center' },
  confetti: { position: 'absolute', width: 8, height: 8, borderRadius: 2, transform: [{ rotate: '20deg' }] },
});
