/** app 1.5: marks a part of a screen the app tour can point at (see tour.ts). Draws nothing itself. */
import React, { useEffect, useRef } from 'react';
import { StyleProp, View, ViewStyle } from 'react-native';
import { registerTarget } from './tour';

export default function TourTarget({ id, style, children }: { id: string; style?: StyleProp<ViewStyle>; children?: React.ReactNode }) {
  const ref = useRef<React.ComponentRef<typeof View>>(null);
  useEffect(() => registerTarget(id, () => ref.current), [id]);
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
}
