/**
 * app 1.5 — the app tour on screen: the page dims, the feature of the current step stays lit with a
 * soft ring, and a small card explains it (Skip · Next · Finish). When the feature isn't on screen,
 * the card is centred and shows a small picture of it instead.
 *
 * Starts on Home a moment after the app is ready (after the permissions screen, never over the
 * update / maintenance screens or the "credits used up" lock), once per tour id; Settings → App tour
 * starts it again. The card follows the phone's light or dark mode: white in light mode, near-black
 * in dark mode.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  FadeInDown,
  FadeInUp,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../i18n/Text';
import PressableScale from '../components/PressableScale';
import Icon from '../components/Icon';
import { tr } from '../i18n/i18n';
import { Theme } from '../theme';
import { type } from '../typography';
import { useRemote } from '../remote/remote';
import { navigationRef } from '../navigation/types';
import { lockCovers, useCredits } from '../credits/credits';
import TourArt from './TourArt';
import { homeScroller, markTourSeen, measureTarget, Rect, setTourActive, tourConfig, tourDue, TourStepKey, useTourForced } from './tour';

const PAD = 6;
const EASE = { duration: 320, easing: Easing.out(Easing.cubic) };
const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
/** parts of Home's scrolling page: brought into view before they are lit */
const ON_HOME_PAGE: TourStepKey[] = ['search', 'festival', 'categories'];

type Step = { key: TourStepKey; title: string; text: string; custom: boolean };

export default function TourOverlay({ theme, ready }: { theme: Theme; ready: boolean }) {
  const { width: W, height: H } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  const loaded = useRemote(s => s.loaded);
  const tourCfg = useRemote(s => s.config?.tour ?? null);
  const seenId = useRemote(s => s.prefs.tour ?? '');
  const credits = useCredits();
  const forced = useTourForced();
  const handledForced = useRef(0);

  const [steps, setSteps] = useState<Step[] | null>(null);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const [placed, setPlaced] = useState(false);
  const labels = useRef({ skip: '', next: '', done: '' });

  // spotlight (animated between steps)
  const sx = useSharedValue(W / 2);
  const sy = useSharedValue(H / 2);
  const sw = useSharedValue(0);
  const sh = useSharedValue(0);
  const lit = useSharedValue(0);
  const pulse = useSharedValue(0);

  const start = useCallback(() => {
    const c = tourConfig();
    labels.current = { skip: c.skip, next: c.next, done: c.done };
    // the credits step only while Credits is on (unless App Center wrote its own text for it)
    const list = c.steps.filter(s => s.key !== 'credits' || credits.on || s.custom);
    if (!list.length) return;
    homeScroller()?.scrollTo(0);
    setTourActive(true);
    setI(0);
    setSteps(list);
  }, [credits.on]);

  // on Home, and not under the "credits used up" lock
  const isHome = useCallback(() => navigationRef.isReady() && navigationRef.getCurrentRoute()?.name === 'Home' && !lockCovers(credits, 'Home'), [credits]);

  // first launch (or a new tour from App Center): on Home, a moment after everything has settled
  useEffect(() => {
    if (!ready || !loaded || steps) return;
    if (!tourDue()) return;
    const t = setTimeout(() => {
      if (isHome() && tourDue()) start();
    }, 2200);
    return () => clearTimeout(t);
  }, [ready, loaded, steps, tourCfg, seenId, start, isHome]);

  // Settings → App tour
  useEffect(() => {
    if (!forced || forced === handledForced.current || !ready) return;
    handledForced.current = forced;
    const t = setTimeout(() => {
      if (isHome()) start();
    }, 700);
    return () => clearTimeout(t);
  }, [forced, ready, start, isHome]);

  // never leave the "tour on screen" flag set when this unmounts (other pop-ups wait for it)
  useEffect(() => () => setTourActive(false), []);

  useEffect(() => {
    if (reduced) return;
    pulse.value = withRepeat(withSequence(withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) }), withTiming(0, { duration: 0 })), -1);
  }, [pulse, reduced]);

  const finish = useCallback(() => {
    markTourSeen();
    setSteps(null);
    setRect(null);
    setPlaced(false);
    lit.value = 0;
    setTourActive(false);
    homeScroller()?.scrollTo(0);
  }, [lit]);

  // find the part of the current step (scrolling Home if needed), then move the light to it
  const step = steps?.[i];
  useEffect(() => {
    if (!step) return;
    let cancelled = false;
    setPlaced(false);
    (async () => {
      let r = step.key === 'credits' ? null : await measureTarget(step.key);
      const top = insets.top + 64;
      const bottom = H - insets.bottom - 76;
      if (r && ON_HOME_PAGE.includes(step.key) && (r.y < top || r.y + Math.min(r.h, H * 0.3) > bottom)) {
        const sc = homeScroller();
        if (sc) {
          // the part's top a little below the middle: room for the card above it
          sc.scrollTo(Math.max(0, sc.y() + r.y - H * 0.42));
          await wait(480);
          if (cancelled) return;
          r = await measureTarget(step.key);
        }
      }
      // a part that is off screen (or covered by the bars) is shown as a picture instead
      if (r && (r.y + r.h < top || r.y > bottom + 70)) r = null;
      if (r && r.h > H * 0.3) r = { ...r, h: H * 0.3 }; // a tall part (Categories): its first rows
      if (cancelled) return;
      setRect(r);
      if (r) {
        sx.value = withTiming(r.x - PAD, EASE);
        sy.value = withTiming(r.y - PAD, EASE);
        sw.value = withTiming(r.w + PAD * 2, EASE);
        sh.value = withTiming(r.h + PAD * 2, EASE);
        lit.value = withTiming(1, EASE);
      } else {
        sx.value = withTiming(W / 2, EASE);
        sy.value = withTiming(H / 2, EASE);
        sw.value = withTiming(0, EASE);
        sh.value = withTiming(0, EASE);
        lit.value = withTiming(0, EASE);
      }
      setPlaced(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [step, H, W, insets.top, insets.bottom, sx, sy, sw, sh, lit]);

  // the update / maintenance screen came up: the tour stops (and comes back next time)
  useEffect(() => {
    if (ready || !steps) return;
    setSteps(null);
    setRect(null);
    setPlaced(false);
    lit.value = 0;
    setTourActive(false);
  }, [ready, steps, lit]);

  // Android back = Skip
  useEffect(() => {
    if (!steps) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      finish();
      return true;
    });
    return () => sub.remove();
  }, [steps, finish]);

  const dimTop = useAnimatedStyle(() => ({ height: Math.max(0, sy.value) }));
  const dimBottom = useAnimatedStyle(() => ({ top: sy.value + sh.value }));
  const dimLeft = useAnimatedStyle(() => ({ top: sy.value, height: sh.value, width: Math.max(0, sx.value) }));
  const dimRight = useAnimatedStyle(() => ({ top: sy.value, height: sh.value, left: sx.value + sw.value }));
  const ring = useAnimatedStyle(() => ({ left: sx.value, top: sy.value, width: sw.value, height: sh.value, opacity: lit.value }));
  const ringPulse = useAnimatedStyle(() => ({
    left: sx.value,
    top: sy.value,
    width: sw.value,
    height: sh.value,
    opacity: lit.value * (1 - pulse.value) * 0.8,
    transform: [{ scale: 1 + pulse.value * 0.06 }],
  }));

  if (!steps || !step) return null;

  const last = i === steps.length - 1;
  const dim = theme.dark ? 'rgba(0,0,0,0.68)' : 'rgba(3,18,38,0.58)';
  const cardBg = theme.dark ? '#121417' : '#FFFFFF';
  const cardLine = theme.dark ? 'rgba(255,255,255,0.10)' : 'rgba(4,51,107,0.10)';
  const cardW = Math.min(W - 32, 380);
  const cardLeft = (W - cardW) / 2;

  // the card goes under the lit part, or over it when the part is low on the screen
  let pos: { top?: number; bottom?: number } | null = null;
  let arrowX = 0;
  let arrowUp = true;
  if (rect) {
    const spaceAbove = rect.y - PAD - insets.top;
    const spaceBelow = H - (rect.y + rect.h + PAD) - insets.bottom;
    const below = spaceBelow >= spaceAbove;
    pos = below ? { top: rect.y + rect.h + PAD + 14 } : { bottom: H - (rect.y - PAD) + 14 };
    arrowUp = below;
    arrowX = Math.min(cardW - 28, Math.max(14, rect.x + rect.w / 2 - cardLeft - 7));
  }

  const next = () => (last ? finish() : setI(n => n + 1));
  const skipLabel = labels.current.skip || tr('Skip');
  const nextLabel = last ? labels.current.done || tr('Finish') : labels.current.next || tr('Next');

  const card = (
    <View style={[styles.card, { width: cardW, backgroundColor: cardBg, borderColor: cardLine }]} accessibilityViewIsModal accessibilityLiveRegion="polite">
      {rect ? (
        <View
          pointerEvents="none"
          style={[
            styles.arrow,
            { left: arrowX, backgroundColor: cardBg, borderColor: cardLine },
            arrowUp ? styles.arrowUp : styles.arrowDown,
          ]}
        />
      ) : null}
      <View style={styles.topRow}>
        <View style={[styles.count, { backgroundColor: theme.accent + (theme.dark ? '2E' : '1F') }]}>
          <Text noTranslate style={[type.caption, { color: theme.accentInk }]}>
            {i + 1} / {steps.length}
          </Text>
        </View>
        <PressableScale onPress={finish} accessibilityRole="button" accessibilityLabel={skipLabel} hitSlop={10} style={styles.skip}>
          <Text noTranslate style={[type.button, { color: theme.muted }]}>
            {skipLabel}
          </Text>
        </PressableScale>
      </View>
      {!rect ? <TourArt step={step.key} theme={theme} credits={credits} /> : null}
      <Text noTranslate={step.custom} style={[type.section, { color: theme.ink }]} accessibilityRole="header">
        {step.title}
      </Text>
      <Text noTranslate={step.custom} style={[type.body, { color: theme.ink2 }]}>
        {step.text}
      </Text>
      <View style={styles.footer}>
        <View style={styles.dots} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {steps.map((s, n) => (
            <View key={s.key} style={[styles.dot, n === i ? [styles.dotOn, { backgroundColor: theme.accent }] : { backgroundColor: theme.dark ? 'rgba(255,255,255,0.22)' : 'rgba(4,51,107,0.18)' }]} />
          ))}
        </View>
        <PressableScale onPress={next} accessibilityRole="button" accessibilityLabel={nextLabel} style={[styles.next, { backgroundColor: theme.accent }]}>
          <Text noTranslate style={[type.button, { color: theme.onAccent }]}>
            {nextLabel}
          </Text>
          <Icon name={last ? 'check' : 'chevron'} size={17} color={theme.onAccent} width={2.4} />
        </PressableScale>
      </View>
    </View>
  );

  return (
    <View style={[StyleSheet.absoluteFill, styles.root]} pointerEvents="auto">
      <Animated.View entering={FadeIn.duration(260)} style={StyleSheet.absoluteFill} pointerEvents="none">
        <Animated.View style={[styles.dim, styles.dimTop, { backgroundColor: dim }, dimTop]} />
        <Animated.View style={[styles.dim, styles.dimBottom, { backgroundColor: dim }, dimBottom]} />
        <Animated.View style={[styles.dim, styles.dimLeft, { backgroundColor: dim }, dimLeft]} />
        <Animated.View style={[styles.dim, styles.dimRight, { backgroundColor: dim }, dimRight]} />
        <Animated.View style={[styles.ring, { borderColor: theme.accent }, ringPulse]} />
        <Animated.View style={[styles.ring, styles.ringMain, { borderColor: theme.accent }, ring]} />
      </Animated.View>
      {placed ? (
        pos ? (
          <Animated.View
            key={`${step.key}-${i}`}
            entering={(arrowUp ? FadeInUp : FadeInDown).duration(260).easing(Easing.out(Easing.cubic))}
            style={[styles.placed, { left: cardLeft }, pos]}>
            {card}
          </Animated.View>
        ) : (
          <View style={[StyleSheet.absoluteFill, styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom }]} pointerEvents="box-none">
            <Animated.View key={`${step.key}-${i}`} entering={FadeInDown.duration(280).easing(Easing.out(Easing.cubic))}>
              {card}
            </Animated.View>
          </View>
        )
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { zIndex: 70, elevation: 70 },
  dim: { position: 'absolute' },
  dimTop: { left: 0, right: 0, top: 0 },
  dimBottom: { left: 0, right: 0, bottom: 0 },
  dimLeft: { left: 0 },
  dimRight: { right: 0 },
  arrowUp: { top: -7, borderRightWidth: 0, borderBottomWidth: 0 },
  arrowDown: { bottom: -7, borderLeftWidth: 0, borderTopWidth: 0 },
  ring: { position: 'absolute', borderRadius: 16, borderWidth: 2 },
  ringMain: { borderWidth: 2.5 },
  placed: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 18,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 10 },
    elevation: 12,
  },
  arrow: { position: 'absolute', width: 14, height: 14, borderWidth: 1, transform: [{ rotate: '45deg' }] },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: 999 },
  skip: { minHeight: 36, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, gap: 12 },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1, flexWrap: 'wrap' },
  dot: { width: 6, height: 6, borderRadius: 3 },
  dotOn: { width: 18 },
  next: { minHeight: 46, paddingHorizontal: 18, borderRadius: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
});
