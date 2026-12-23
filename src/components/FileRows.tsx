/**
 * App 1.2.6: the list of files on the processing card (server tools, two or more files), like the
 * website: name, size, status, and a thin bar (a moving bar while the step can't be measured).
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, ScrollView, StyleSheet, View } from 'react-native';
import Text from '../i18n/Text';
import Icon from './Icon';
import { tr } from '../i18n/i18n';
import { formatBytes } from '../store/files';
import { FileRow, rowCounts } from '../lib/fileRows';
import { Theme } from '../theme';
import { type } from '../typography';

function statusText(r: FileRow): string {
  switch (r.status) {
    case 'uploading':
      return tr('Uploading {p}%', { p: r.progress ?? 0 });
    case 'queued':
      return tr('In line');
    case 'processing':
      return r.progress !== null ? tr('Processing {p}%', { p: r.progress }) : tr('Processing');
    case 'downloading':
      return r.progress !== null ? tr('Downloading {p}%', { p: r.progress }) : tr('Downloading');
    case 'done':
      return tr('Done');
    case 'failed':
      return r.error ? r.error : tr('Failed');
    default:
      return tr('Waiting');
  }
}

/** A bar segment that slides back and forth (still when the phone asks for less motion). */
function MovingBar({ color, width }: { color: string; width: number }) {
  const x = useRef(new Animated.Value(0)).current;
  const [still, setStill] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then(v => live && setStill(v))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    if (still || width <= 0) return;
    x.setValue(0);
    const loop = Animated.loop(Animated.timing(x, { toValue: 1, duration: 1100, easing: Easing.inOut(Easing.ease), useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [still, width, x]);
  const seg = Math.max(24, width * 0.35);
  const translateX = x.interpolate({ inputRange: [0, 1], outputRange: [-seg, width] });
  return <Animated.View style={[styles.moving, { width: seg, backgroundColor: color, transform: [{ translateX: still ? 0 : translateX }] }]} />;
}

export function Row({ r, theme }: { r: FileRow; theme: Theme }) {
  const failed = r.status === 'failed';
  const done = r.status === 'done';
  const moving = r.progress === null && (r.status === 'processing' || r.status === 'queued' || r.status === 'downloading');
  const icon = done ? 'check' : failed ? 'info' : 'file';
  const iconColor = done ? theme.accentInk : failed ? theme.danger : theme.muted;
  const text = statusText(r);
  const [w, setW] = useState(0);
  return (
    <View style={[styles.row, { borderColor: failed ? theme.danger : theme.line, backgroundColor: theme.surface }]} accessible accessibilityLabel={`${r.name}, ${text}`}>
      <View style={styles.top}>
        <Icon name={icon} size={16} color={iconColor} />
        <Text style={[type.bodySm, styles.name, { color: theme.ink }]} numberOfLines={1} ellipsizeMode="middle">
          {r.name}
        </Text>
        {r.size > 0 ? <Text style={[type.caption, styles.size, { color: theme.muted }]}>{formatBytes(r.size)}</Text> : null}
        <Text style={[type.caption, styles.st, { color: failed ? theme.danger : theme.muted }]} numberOfLines={1}>
          {failed ? tr('Failed') : text}
        </Text>
      </View>
      {/* 1.2.6: the reason on its own line, so the file's name stays readable */}
      {failed && r.error ? <Text style={[type.caption, { color: theme.danger }]}>{r.error}</Text> : null}
      <View style={[styles.track, { backgroundColor: theme.surface2 }]} onLayout={e => setW(e.nativeEvent.layout.width)}>
        {moving ? (
          <MovingBar color={theme.accent} width={w} />
        ) : (
          <View style={[styles.fill, { width: `${done ? 100 : failed ? 0 : (r.progress ?? 0)}%`, backgroundColor: theme.accent }]} />
        )}
      </View>
    </View>
  );
}

export default function FileRows({ rows, theme }: { rows: FileRow[]; theme: Theme }) {
  if (rows.length < 2) return null;
  const c = rowCounts(rows);
  return (
    <View style={styles.wrap}>
      <Text style={[type.caption, styles.count, { color: theme.ink2 }]} accessibilityLiveRegion="polite">
        {tr('{done} of {n} files done', { done: c.done, n: c.total })}
      </Text>
      <ScrollView style={styles.scroll} contentContainerStyle={styles.list} nestedScrollEnabled showsVerticalScrollIndicator>
        {rows.map((r, i) => (
          <Row key={`${i}-${r.name}`} r={r} theme={theme} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignSelf: 'stretch', gap: 6 },
  count: { textAlign: 'center' },
  scroll: { maxHeight: 250, alignSelf: 'stretch' },
  list: { gap: 6 },
  row: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingTop: 9, paddingBottom: 10, gap: 7 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { flex: 1, minWidth: 0 },
  size: { flexShrink: 0 },
  st: { flexShrink: 0, maxWidth: '45%', textAlign: 'right' },
  track: { height: 4, borderRadius: 99, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 99 },
  moving: { position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: 99 },
});
