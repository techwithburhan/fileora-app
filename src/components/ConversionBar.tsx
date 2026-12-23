/**
 * App 1.6: a slim bar above the tab bar on every screen while a conversion runs (or has just ended):
 * "Converting · 3 of 7 files · 42%". Tapping it opens the Conversion screen. It is hidden on the
 * Conversion screen itself and on a tool's own screen, which show the progress already.
 */
import React, { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Text from '../i18n/Text';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { convs, countsOf, isActive, useConversions } from '../lib/conversions';
import { navigationRef } from '../navigation/types';
import { tr } from '../i18n/i18n';
import { Theme } from '../theme';
import { type } from '../typography';

export default function ConversionBar({ theme }: { theme: Theme }) {
  const all = useConversions();
  const insets = useSafeAreaInsets();
  const [route, setRoute] = useState<string | undefined>(undefined);
  useEffect(() => {
    const read = () => setRoute(navigationRef.getCurrentRoute()?.name);
    read();
    return navigationRef.addListener('state', read);
  }, []);

  const active = all.filter(c => isActive(c.state));
  // an ended conversion stays until the person has seen it
  const ended = all.find(c => !isActive(c.state) && !c.seenDone && c.endedAt && Date.now() - c.endedAt < 10 * 60000);
  const c = active[0] ?? ended;
  if (!c || route === 'Conversion' || route === 'Process') return null;

  const k = countsOf(c);
  const bad = c.state === 'failed' || c.state === 'interrupted' || (c.state === 'done' && k.failed > 0 && !k.done);
  const text = isActive(c.state)
    ? `${active.length > 1 ? tr('{n} conversions', { n: active.length }) : tr('Converting')}${k.total > 1 && active.length === 1 ? ` · ${tr('{done} of {total} files', { done: k.done, total: k.total })}` : ''}${c.percent !== null && c.state !== 'waiting-net' ? ` · ${c.percent}%` : ''}`
    : c.state === 'done'
      ? bad
        ? tr('{tool} didn’t finish', { tool: c.toolName })
        : tr('{tool} is ready', { tool: c.toolName })
      : tr('{tool} didn’t finish', { tool: c.toolName });
  const bg = bad ? theme.danger : theme.accent;
  return (
    <View style={[styles.wrap, { bottom: insets.bottom + 76 }]} pointerEvents="box-none">
      <PressableScale
        onPress={() => {
          convs.markSeen(c.id);
          if (navigationRef.isReady()) navigationRef.navigate('Conversion', { id: c.id });
        }}
        accessibilityRole="button"
        accessibilityLabel={text}
        style={[styles.bar, { backgroundColor: bg }]}>
        <Icon name={isActive(c.state) ? 'refresh' : bad ? 'info' : 'check'} size={18} color={theme.onAccent} />
        <Text style={[type.caption, styles.text, { color: theme.onAccent }]} numberOfLines={1}>
          {text}
        </Text>
        {!isActive(c.state) && (
          <PressableScale onPress={() => convs.markSeen(c.id)} accessibilityRole="button" accessibilityLabel={tr('Close')} hitSlop={10}>
            <Icon name="close" size={16} color={theme.onAccent} />
          </PressableScale>
        )}
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 16, right: 16, alignItems: 'center' },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 11, minWidth: 220, maxWidth: '100%' },
  text: { flexShrink: 1 },
});
