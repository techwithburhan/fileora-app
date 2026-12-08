/**
 * App 1.2.5: "Report a problem". The report goes to the website (POST /wp-json/fileora/v1/feedback)
 * and appears in Fileora → Reports & Feedback. Sent with it: the category, the message, the tool
 * (when opened from a tool), the app version and the phone's system version. No account, no file
 * and no file name; the e-mail address is optional and only used to answer.
 *
 * Opened from Settings → More → Report a problem, and from a tool's error message. App Center can
 * switch the form off (Settings controls → "Report a problem").
 */
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import Animated, { FadeIn } from 'react-native-reanimated';
import Text from '../i18n/Text';
import StackHeader from '../components/StackHeader';
import Icon from '../components/Icon';
import PressableScale from '../components/PressableScale';
import Segmented from '../components/Segmented';
import { SITE } from '../config';
import { RootStackParamList } from '../navigation/types';
import { Theme } from '../theme';
import { type } from '../typography';
import { tr } from '../i18n/i18n';
import { Category, CATEGORIES, reportBody } from '../lib/report';
import Backdrop from '../components/Backdrop';

export default function ReportScreen({ theme }: { theme: Theme }) {
  const nav = useNavigation();
  const { params } = useRoute<RouteProp<RootStackParamList, 'Report'>>();
  const [category, setCategory] = useState<Category>('problem');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState('');

  const send = async () => {
    if (message.trim().length < 5) {
      setError(tr('Please describe the problem in a few words.'));
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError(tr('Please check the e-mail address, or leave it empty.'));
      return;
    }
    setSending(true);
    setError('');
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch(`${SITE}/wp-json/fileora/v1/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(reportBody({ category, message, email, tool: params?.tool, error: params?.error })),
        signal: ctl.signal,
      });
      const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string };
      if (!r.ok) throw new Error(j.error || tr('Your report couldn’t be sent (error {code}). Please try again.', { code: r.status }));
      setSent(j.message || tr('Thank you. Your report was sent.'));
    } catch (e) {
      setError(e instanceof Error && e.name !== 'AbortError' ? e.message : tr('Your report couldn’t be sent. Check your internet connection and try again.'));
    } finally {
      clearTimeout(timer);
      setSending(false);
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <StackHeader title={tr('Report a problem')} theme={theme} onBack={() => nav.goBack()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {sent ? (
            <Animated.View entering={FadeIn.duration(300)} style={[styles.card, styles.center, { backgroundColor: theme.surface, borderColor: theme.line }]} accessibilityLiveRegion="polite">
              <View style={[styles.okIcon, { backgroundColor: theme.accent + '1F' }]}>
                <Icon name="check" size={26} color={theme.accentInk} width={2.4} />
              </View>
              <Text style={[type.heading, styles.centerText, { color: theme.ink }]}>{sent}</Text>
              <PressableScale onPress={() => nav.goBack()} accessibilityRole="button" style={[styles.btn, { backgroundColor: theme.accent }]}>
                <Text style={[type.button, { color: theme.onAccent }]}>Done</Text>
              </PressableScale>
            </Animated.View>
          ) : (
            <>
              <Text style={[type.bodySm, { color: theme.ink2 }]}>
                Tell us what happened. Your report goes to the Fileora team. Your files are not sent with it.
              </Text>
              <Text style={[type.section, { color: theme.ink }]}>What happened?</Text>
              <Segmented items={CATEGORIES} value={category} onChange={setCategory} theme={theme} wrap />
              <Text style={[type.section, { color: theme.ink }]}>Describe it</Text>
              <TextInput
                value={message}
                onChangeText={setMessage}
                multiline
                maxLength={2000}
                placeholder={tr('What did you do, and what went wrong? Please don’t include passwords or personal data.')}
                placeholderTextColor={theme.muted}
                accessibilityLabel={tr('Describe it')}
                style={[styles.input, styles.area, { color: theme.ink, borderColor: theme.line, backgroundColor: theme.surface }]}
                textAlignVertical="top"
              />
              <Text style={[type.section, { color: theme.ink }]}>E-mail (optional)</Text>
              <TextInput
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                placeholder={tr('Only to answer you')}
                placeholderTextColor={theme.muted}
                accessibilityLabel={tr('E-mail (optional)')}
                style={[styles.input, { color: theme.ink, borderColor: theme.line, backgroundColor: theme.surface }]}
              />
              {params?.tool ? <Text style={[type.caption, { color: theme.muted }]}>{tr('Tool: {tool}', { tool: params.tool })}</Text> : null}
              {error ? (
                <View style={[styles.note, { backgroundColor: theme.warnBg, borderColor: theme.warnLine }]} accessibilityLiveRegion="assertive">
                  <Icon name="info" size={18} color={theme.warnInk} />
                  <Text style={[type.bodySm, styles.flex, { color: theme.ink }]}>{error}</Text>
                </View>
              ) : null}
              <PressableScale onPress={send} disabled={sending} accessibilityRole="button" accessibilityState={{ disabled: sending }} style={[styles.btn, { backgroundColor: theme.accent }]}>
                {sending ? <ActivityIndicator color={theme.onAccent} /> : <Icon name="mail" size={18} color={theme.onAccent} />}
                <Text style={[type.button, { color: theme.onAccent }]}>{sending ? 'Sending…' : 'Send report'}</Text>
              </PressableScale>
              <Text style={[type.caption, { color: theme.muted }]}>
                Sent with the report: the app version and your phone’s system version. No account and no files.
              </Text>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 12, paddingBottom: 40 },
  card: { borderWidth: 1, borderRadius: 18, padding: 20, gap: 14 },
  center: { alignItems: 'center' },
  centerText: { textAlign: 'center' },
  okIcon: { width: 56, height: 56, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, fontSize: 16 },
  area: { minHeight: 130 },
  note: { flexDirection: 'row', gap: 10, borderWidth: 1, borderRadius: 14, padding: 12, alignItems: 'flex-start' },
  btn: { flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 14, paddingVertical: 14, paddingHorizontal: 18, alignSelf: 'stretch' },
});
