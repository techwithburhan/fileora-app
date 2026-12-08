/**
 * app 1.4 — Fileora's social profiles under the version in Settings. The addresses come from
 * App Center → Manage → Links (empty = that icon is hidden). Simple one-colour icons, drawn here,
 * the same on Android and iOS; each is a 44 × 44 touch target that opens the profile.
 */
import React from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import PressableScale from './PressableScale';
import { tr } from '../i18n/i18n';
import { glass, Theme } from '../theme';
import type { SocialLinks as Links } from '../remote/remote';

const ORDER: { key: keyof Links; name: string }[] = [
  { key: 'linkedin', name: 'LinkedIn' },
  { key: 'instagram', name: 'Instagram' },
  { key: 'youtube', name: 'YouTube' },
  { key: 'facebook', name: 'Facebook' },
];

function Glyph({
  k,
  color,
  cut,
}: {
  k: keyof Links;
  color: string;
  cut: string;
}) {
  const p = { width: 20, height: 20, viewBox: '0 0 24 24' } as const;
  switch (k) {
    case 'linkedin':
      return (
        <Svg {...p}>
          <Rect x={3} y={9} width={4} height={12} rx={1} fill={color} />
          <Circle cx={5} cy={5} r={2.2} fill={color} />
          <Path
            d="M10 9h3.8v1.8c.6-1.1 2-2.1 4-2.1 3.3 0 4.2 2.1 4.2 5V21h-4v-6.2c0-1.4-.3-2.6-1.9-2.6-1.7 0-2.1 1.2-2.1 2.6V21h-4V9z"
            fill={color}
          />
        </Svg>
      );
    case 'instagram':
      return (
        <Svg {...p}>
          <Rect
            x={3}
            y={3}
            width={18}
            height={18}
            rx={5.5}
            stroke={color}
            strokeWidth={2}
            fill="none"
          />
          <Circle
            cx={12}
            cy={12}
            r={4.2}
            stroke={color}
            strokeWidth={2}
            fill="none"
          />
          <Circle cx={17.3} cy={6.7} r={1.3} fill={color} />
        </Svg>
      );
    case 'youtube':
      return (
        <Svg {...p}>
          <Rect x={2} y={5} width={20} height={14} rx={4.5} fill={color} />
          <Path d="M10 9l5.5 3L10 15z" fill={cut} />
        </Svg>
      );
    default:
      return (
        <Svg {...p}>
          <Path
            d="M13.5 22v-8h2.7l.4-3.2h-3.1V8.8c0-.9.3-1.6 1.6-1.6h1.7V4.4c-.3 0-1.3-.1-2.5-.1-2.5 0-4.1 1.5-4.1 4.2v2.3H7.4V14h2.8v8h3.3z"
            fill={color}
          />
        </Svg>
      );
  }
}

export default function SocialLinks({
  theme,
  links,
}: {
  theme: Theme;
  links?: Links;
}) {
  const shown = ORDER.filter(o => links?.[o.key]);
  if (!shown.length) return null;
  return (
    <View
      style={styles.row}
      accessibilityRole="toolbar"
      accessibilityLabel={tr('Fileora on social media')}
    >
      {shown.map(o => (
        <PressableScale
          key={o.key}
          onPress={() => Linking.openURL(links![o.key]!).catch(() => {})}
          accessibilityRole="link"
          accessibilityLabel={tr('Fileora on {network}', { network: o.name })}
          hitSlop={4}
          style={[styles.btn, glass(theme, 22, true)]}
        >
          <Glyph k={o.key} color={theme.ink} cut={theme.card} />
        </PressableScale>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 6,
    justifyContent: 'center',
  },
  btn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
