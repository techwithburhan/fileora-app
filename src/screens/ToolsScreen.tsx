import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, TextInput, TextInputInstance, View } from 'react-native';
import Text from '../i18n/Text';
import Animated, { LinearTransition, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { RouteProp, useNavigation, useRoute } from '@react-navigation/native';
import { headerScroll, useHeaderScroll } from '../components/headerScroll';
import Icon from '../components/Icon';
import PressableScale from '../components/PressableScale';
import { ToolCard } from '../components/ToolCard';
import { CATEGORIES, CategoryId } from '../data/tools';
import { useVisibleTools } from '../remote/useTools';
import { remote } from '../remote/remote';
import { TabParamList } from '../navigation/types';
import { glass, Theme } from '../theme';
import PullRefresh from '../components/PullRefresh';
import { tr } from '../i18n/i18n';
import Backdrop from '../components/Backdrop';


export default function ToolsScreen({ theme }: { theme: Theme }) {
  const nav = useNavigation();
  const route = useRoute<RouteProp<TabParamList, 'Tools'>>();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CategoryId | 'all'>('all');
  const input = useRef<TextInputInstance>(null);
  const scrollY = useSharedValue(0);
  useHeaderScroll(scrollY);
  const onScroll = useAnimatedScrollHandler(e => {
    scrollY.value = e.contentOffset.y;
    headerScroll.value = e.contentOffset.y;
  });

  useEffect(() => {
    if (route.params?.cat) setCat(route.params.cat);
  }, [route.params?.cat]);
  useEffect(() => {
    if (route.params?.focus) {
      setCat('all');
      setTimeout(() => input.current?.focus(), 250);
    }
  }, [route.params?.focus]);

  const tools = useVisibleTools();
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return tools.filter(t => {
      if (cat !== 'all' && t.cat !== cat) return false;
      // English and the app language, so "संपीड़ित" finds Compress PDF as well as "compress"
      const hay = `${t.name} ${t.desc} ${t.keys} ${tr(t.name)} ${tr(t.desc)}`.toLowerCase();
      return words.every(w => hay.includes(w));
    });
  }, [q, cat, tools]);

  const chips = [{ id: 'all' as const, name: 'All', count: tools.length }, ...CATEGORIES.map(c => ({ ...c, count: tools.filter(t => t.cat === c.id).length }))];

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <PullRefresh theme={theme} onRefresh={() => remote.refresh(true)} scrollY={scrollY}>
        <Animated.FlatList
        data={list}
        keyExtractor={t => t.id}
        numColumns={2}
        onScroll={onScroll}
        scrollEventThrottle={16}
        itemLayoutAnimation={LinearTransition.duration(220)}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.content}
        columnWrapperStyle={styles.col}
        ListHeaderComponent={
          <View style={styles.head}>
            <View style={[styles.search, glass(theme)]}>
              <Icon name="search" size={20} color={theme.muted} />
              <TextInput
                ref={input}
                value={q}
                onChangeText={setQ}
                placeholder={tr('Search {n} tools…', { n: tools.length })}
                placeholderTextColor={theme.muted}
                style={[styles.input, { color: theme.ink }]}
                accessibilityLabel={tr('Search tools')}
                returnKeyType="search"
                autoCorrect={false}
              />
              {q ? (
                <PressableScale onPress={() => setQ('')} accessibilityRole="button" accessibilityLabel={tr('Clear search')} hitSlop={10}>
                  <Icon name="close" size={18} color={theme.muted} />
                </PressableScale>
              ) : null}
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} style={styles.chipsOuter}>
              {chips.map(c => {
                const on = c.id === cat;
                return (
                  <PressableScale
                    key={c.id}
                    onPress={() => setCat(c.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    style={[styles.chip, { backgroundColor: on ? theme.accent : theme.surface, borderColor: on ? theme.accent : theme.line }]}>
                    <Text style={[styles.chipText, { color: on ? theme.onAccent : theme.ink2 }]}>
                      {c.name} · {c.count}
                    </Text>
                  </PressableScale>
                );
              })}
            </ScrollView>
            <Text style={[styles.count, { color: theme.muted }]} accessibilityLiveRegion="polite">
              {list.length} {list.length === 1 ? 'tool' : 'tools'}
            </Text>
          </View>
        }
        ListEmptyComponent={<Text style={[styles.empty, { color: theme.muted }]}>{tr('No tool matches “{q}”. Try another word.', { q })}</Text>}
        renderItem={({ item, index }) => <ToolCard tool={item} theme={theme} index={index} onPress={() => nav.navigate('Tool', { id: item.id })} />}
        />
      </PullRefresh>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 28, gap: 12 },
  col: { gap: 12 },
  head: { gap: 12 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, minHeight: 52 },
  input: { flex: 1, fontSize: 16, paddingVertical: 10 },
  chipsOuter: { marginHorizontal: -16 },
  chips: { paddingHorizontal: 16, gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 14, minHeight: 38, justifyContent: 'center' },
  chipText: { fontSize: 14, fontWeight: '700' },
  count: { fontSize: 13, fontWeight: '600' },
  empty: { textAlign: 'center', marginTop: 30, fontSize: 15 },
});
