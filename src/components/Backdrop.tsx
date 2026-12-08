/**
 * app 1.4 — the soft page backdrop behind the glass cards: a gentle gradient with two colour glows
 * (Fileora blue at the top, green at the bottom). One static SVG per screen, no animation, so it
 * costs almost nothing; the see-through cards on top of it give the glass look.
 */
import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, {
  Defs,
  LinearGradient,
  RadialGradient,
  Rect,
  Stop,
  Circle,
} from 'react-native-svg';
import type { Theme } from '../theme';

function BackdropBase({ theme }: { theme: Theme }) {
  const [top, bottom, glowA, glowB] = theme.backdrop;
  const [oa, ob] = theme.glow;
  return (
    <View
      pointerEvents="none"
      style={StyleSheet.absoluteFill}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <Svg
        width="100%"
        height="100%"
        preserveAspectRatio="none"
        viewBox="0 0 100 200"
      >
        <Defs>
          <LinearGradient id="fo-bg" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} />
            <Stop offset="1" stopColor={bottom} />
          </LinearGradient>
          <RadialGradient id="fo-ga" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={glowA} stopOpacity={oa} />
            <Stop offset="1" stopColor={glowA} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="fo-gb" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={glowB} stopOpacity={ob} />
            <Stop offset="1" stopColor={glowB} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100" height="200" fill="url(#fo-bg)" />
        <Circle cx="88" cy="18" r="62" fill="url(#fo-ga)" />
        <Circle cx="6" cy="168" r="58" fill="url(#fo-gb)" />
      </Svg>
    </View>
  );
}

export default memo(
  BackdropBase,
  (a, b) => a.theme.backdrop === b.theme.backdrop,
);
