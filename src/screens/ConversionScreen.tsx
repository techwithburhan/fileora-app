/**
 * App 1.6: the Conversion screen. One clean page for a running or finished conversion:
 * a circular progress with the percentage, the status ("Uploading 80%", "Converting files"), how many
 * files are completed / pending / failed, and each file with its own status. The conversion goes on
 * when the person leaves this screen (or the app): it belongs to the manager in lib/conversions.ts.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { AppState, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { RouteProp, StackActions, useNavigation, useRoute } from '@react-navigation/native';
import Text from '../i18n/Text';
import Backdrop from '../components/Backdrop';
import Icon from '../components/Icon';
import PressableScale from '../components/PressableScale';
import StackHeader from '../components/StackHeader';
import { Row } from '../components/FileRows';
import { Conv, convs, countsOf, isActive, useConversion } from '../lib/conversions';
import { native } from '../lib/native';
import { enableNotifications, openSystemSettings } from '../remote/push';
import { RootStackParamList } from '../navigation/types';
import { tr } from '../i18n/i18n';
import { Theme } from '../theme';
import { type } from '../typography';

const SIZE = 168;
const STROKE = 12;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/** A ring with the percentage in the middle (a quarter ring when the step can't be measured). */
export function Ring({ percent, theme, color }: { percent: number | null; theme: Theme; color: string }) {
  const f = percent === null ? 0.25 : Math.max(0, Math.min(100, percent)) / 100;
  return (
    <View style={styles.ringBox} accessible accessibilityRole="progressbar" accessibilityValue={percent === null ? undefined : { min: 0, max: 100, now: percent }}>
      <Svg width={SIZE} height={SIZE}>
        <Circle cx={SIZE / 2} cy={SIZE / 2} r={R} stroke={theme.surface2} strokeWidth={STROKE} fill="none" />
        <Circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={R}
          stroke={color}
          strokeWidth={STROKE}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${C * f} ${C}`}
          rotation={-90}
          originX={SIZE / 2}
          originY={SIZE / 2}
        />
      </Svg>
      <View style={styles.ringText} pointerEvents="none">
        <Text style={[styles.pct, { color: theme.ink }]}>{percent === null ? '…' : `${percent}%`}</Text>
      </View>
    </View>
  );
}

function headline(c: Conv): string {
  switch (c.state) {
    case 'done':
      return countsOf(c).failed ? tr('Finished with some errors') : tr('Conversion complete');
    case 'failed':
      return tr('Conversion failed');
    case 'interrupted':
      return tr('Conversion stopped');
    case 'cancelled':
      return tr('Conversion cancelled');
    case 'waiting-net':
      return tr('Waiting for the internet');
    default:
      return tr('Converting files');
  }
}

/**
 * App 1.6.1, Android: true while the phone has notifications for Fileora switched off. Then the progress
 * notification can't show, and the person should know why (and be able to turn them on from here).
 */
function useNotifOff(on: boolean): { off: boolean; turnOn: () => void } {
  const [off, setOff] = useState(false);
  const refresh = useCallback(() => {
    native
      .notificationStatus()
      .then(s => setOff(!!s && s.enabled === false))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!on || Platform.OS !== 'android') return;
    refresh();
    const sub = AppState.addEventListener('change', s => s === 'active' && refresh());
    return () => sub.remove();
  }, [on, refresh]);
  const turnOn = useCallback(() => {
    (async () => {
      const r = await enableNotifications();
      const s = await native.notificationStatus().catch(() => null);
      if (r === 'blocked' || (s && s.enabled === false)) openSystemSettings();
      refresh();
    })().catch(() => {});
  }, [refresh]);
  return { off: on && Platform.OS === 'android' && off, turnOn };
}

export default function ConversionScreen({ theme }: { theme: Theme }) {
  const nav = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Conversion'>>();
  const c = useConversion(params?.id);
  const notif = useNotifOff(!!c && isActive(c.state));

  useEffect(() => {
    if (c && !isActive(c.state)) convs.markSeen(c.id);
  }, [c]);

  if (!c) {
    return (
      <View style={[styles.flex, { backgroundColor: theme.bg }]}>
        <Backdrop theme={theme} />
        <StackHeader title={tr('Conversion')} theme={theme} onBack={() => nav.goBack()} />
        <View style={styles.empty}>
          <Text style={[type.body, { color: theme.muted, textAlign: 'center' }]}>No conversion is running. Start one from any tool.</Text>
        </View>
      </View>
    );
  }

  const k = countsOf(c);
  const active = isActive(c.state);
  const bad = c.state === 'failed' || c.state === 'interrupted' || (c.state === 'done' && k.failed > 0 && !k.done);
  const color = bad ? theme.danger : theme.accent;

  const viewResults = () => {
    // the tool's own screen is still open below this one: it shows the results (share, ZIP…)
    const routes = nav.getState()?.routes ?? [];
    const prev = routes[routes.length - 2];
    const p = prev?.params as { tool?: string } | undefined;
    if (prev?.name === 'Process' && p?.tool === c.tool) nav.goBack();
    else nav.dispatch(StackActions.popTo('Tabs', { screen: 'Files' }));
  };
  const openTool = () => nav.dispatch(StackActions.push('Process', { tool: c.tool, fileIds: c.fileIds.filter((x): x is string => !!x) }));
  const retry = () => {
    const fn = convs.retryOf(c.id);
    if (fn) {
      fn();
      return;
    }
    // the tool's screen was closed: open it with the files again (only the ones that failed, when known)
    const failedIds = c.rows.map((r, i) => (r.status === 'failed' ? c.fileIds[i] : null)).filter((x): x is string => !!x);
    const ids = failedIds.length ? failedIds : c.fileIds.filter((x): x is string => !!x);
    nav.dispatch(StackActions.push('Process', { tool: c.tool, fileIds: ids }));
  };
  const cancel = () => {
    const fn = convs.cancelOf(c.id);
    if (fn) fn();
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <StackHeader title={tr('Conversion')} theme={theme} onBack={() => nav.goBack()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.card, { backgroundColor: theme.card, borderColor: theme.glassLine }]}>
          <Text style={[type.heading, { color: theme.ink2 }]}>{c.toolName}</Text>
          <Ring percent={active && c.state === 'waiting-net' ? null : c.percent} theme={theme} color={color} />
          <Text style={[type.section, styles.center, { color: theme.ink }]} accessibilityRole="header">
            {headline(c)}
          </Text>
          <Text style={[type.body, styles.center, { color: bad ? theme.danger : theme.muted }]} accessibilityLiveRegion="polite">
            {c.state === 'waiting-net' ? tr('The conversion starts by itself when your internet is back.') : c.error && !active ? c.error : tr(c.label)}
          </Text>
          <View style={styles.counts}>
            <Count label={tr('Completed')} n={k.done} color={theme.accentInk} theme={theme} />
            <Count label={tr('Pending')} n={k.pending} color={theme.ink} theme={theme} />
            <Count label={tr('Failed')} n={k.failed} color={k.failed ? theme.danger : theme.muted} theme={theme} />
          </View>
        </View>

        {active && (
          <View style={[styles.note, { backgroundColor: theme.surface2 }]}>
            <Icon name="info" size={18} color={theme.muted} />
            <Text style={[type.caption, styles.noteText, { color: theme.ink2 }]}>
              {Platform.OS === 'android'
                ? 'You can leave this screen or the app. Fileora keeps converting and shows the progress in a notification.'
                : 'You can leave this screen. If you leave the app, iOS may pause it: the server keeps working and Fileora gets your files when you come back.'}
            </Text>
          </View>
        )}

        {active && notif.off && (
          <View style={[styles.note, styles.noteCol, { backgroundColor: theme.surface2 }]}>
            <View style={styles.noteRow}>
              <Icon name="info" size={18} color={theme.danger} />
              <Text style={[type.caption, styles.noteText, { color: theme.ink2 }]}>
                Notifications are off for Fileora, so you won’t see the progress when you leave the app. Turn them on to follow it from the notification panel.
              </Text>
            </View>
            <Btn theme={theme} kind="soft" text={tr('Turn on notifications')} onPress={notif.turnOn} />
          </View>
        )}

        <View style={styles.rows}>
          {c.rows.map((r, i) => (
            <Row key={`${i}-${r.name}`} r={r} theme={theme} />
          ))}
        </View>

        <View style={styles.actions}>
          {active ? (
            <>
              <Btn theme={theme} kind="soft" text={tr('Continue in background')} onPress={() => nav.goBack()} />
              {!!convs.cancelOf(c.id) && <Btn theme={theme} kind="line" text={tr('Cancel conversion')} onPress={cancel} />}
            </>
          ) : c.state === 'done' ? (
            <>
              <Btn theme={theme} kind="solid" text={tr('View results')} onPress={viewResults} />
              {k.failed > 0 && <Btn theme={theme} kind="line" text={tr('Retry failed files')} onPress={retry} />}
            </>
          ) : c.state === 'interrupted' ? (
            <>
              <Btn theme={theme} kind="solid" text={tr('Get the results')} onPress={openTool} />
              <Btn theme={theme} kind="line" text={tr('Try again')} onPress={retry} />
            </>
          ) : (
            <Btn theme={theme} kind="solid" text={tr('Try again')} onPress={retry} />
          )}
        </View>
      </ScrollView>
    </View>
  );
}

function Count({ label, n, color, theme }: { label: string; n: number; color: string; theme: Theme }) {
  return (
    <View style={styles.count} accessible accessibilityLabel={`${label}: ${n}`}>
      <Text style={[styles.countN, { color }]}>{n}</Text>
      <Text style={[type.caption, { color: theme.muted }]}>{label}</Text>
    </View>
  );
}

function Btn({ theme, kind, text, onPress }: { theme: Theme; kind: 'solid' | 'soft' | 'line'; text: string; onPress: () => void }) {
  const bg = kind === 'solid' ? theme.accent : kind === 'soft' ? theme.surface2 : 'transparent';
  const fg = kind === 'solid' ? theme.onAccent : theme.ink;
  return (
    <PressableScale onPress={onPress} accessibilityRole="button" style={[styles.btn, { backgroundColor: bg, borderColor: kind === 'line' ? theme.line : 'transparent', borderWidth: kind === 'line' ? 1 : 0 }]}>
      <Text style={[type.button, { color: fg }]}>{text}</Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  card: { borderRadius: 22, borderWidth: 1, padding: 20, alignItems: 'center', gap: 10 },
  ringBox: { width: SIZE, height: SIZE, marginVertical: 6 },
  ringText: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' },
  pct: { fontSize: 34, lineHeight: 40, fontWeight: '800' },
  center: { textAlign: 'center' },
  counts: { flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-around', marginTop: 6 },
  count: { alignItems: 'center', minWidth: 80 },
  countN: { fontSize: 24, lineHeight: 30, fontWeight: '800' },
  note: { flexDirection: 'row', gap: 10, alignItems: 'center', borderRadius: 14, padding: 12 },
  noteText: { flex: 1 },
  noteCol: { flexDirection: 'column', alignItems: 'stretch', gap: 10 },
  noteRow: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  rows: { gap: 8 },
  actions: { gap: 10, marginTop: 4 },
  btn: { minHeight: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16 },
});
