/**
 * App 1.2.7: a grid made of real rows (N cells per row, each cell flex: 1).
 *
 * Before, grids were one wrapping row with exact cell widths (lib/useCells). On several phones
 * (Motorola, Samsung, OnePlus: fractional screen densities, larger Display size) the second cell
 * still didn't fit by a fraction of a pixel, so every card wrapped and sat alone at half width.
 * Rows never wrap: the cells share each row's width, whatever the screen, font or display size.
 */
import React from 'react';
import { LayoutChangeEvent, StyleProp, View, ViewStyle } from 'react-native';

export default function Rows({ columns, gap, children, style, onLayout }: { columns: number; gap: number; children: React.ReactNode; style?: StyleProp<ViewStyle>; onLayout?: (e: LayoutChangeEvent) => void }) {
  const items = React.Children.toArray(children);
  const n = Math.max(1, Math.floor(columns));
  const rows: React.ReactNode[][] = [];
  for (let i = 0; i < items.length; i += n) rows.push(items.slice(i, i + n));
  return (
    <View style={[{ gap }, style]} onLayout={onLayout}>
      {rows.map((row, r) => (
        <View key={r} style={{ flexDirection: 'row', gap, alignItems: 'stretch' }}>
          {row.map((cell, c) => (
            <View key={c} style={{ flex: 1, minWidth: 0 }}>
              {cell}
            </View>
          ))}
          {Array.from({ length: n - row.length }, (_, k) => (
            <View key={`pad${k}`} style={{ flex: 1 }} />
          ))}
        </View>
      ))}
    </View>
  );
}
