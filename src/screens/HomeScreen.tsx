import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Image, StyleSheet, useWindowDimensions, View } from 'react-native';
import Text from '../i18n/Text';
import Animated, { Easing, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue, useReducedMotion, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import { headerScroll, useHeaderScroll } from '../components/headerScroll';
import Rows from '../components/Rows';
import Icon, { IconName } from '../components/Icon';
import PressableScale from '../components/PressableScale';
import { ToolChip } from '../components/ToolCard';
import FileRow from '../components/FileRow';
import Segmented from '../components/Segmented';
import { UsageDonut, WeekBars } from '../components/UsageCharts';
import { CATEGORIES } from '../data/tools';
import HomeBanners from '../components/HomeBanners';
import DailyPopup from '../components/DailyPopup';
import NativeAdCard from '../ads/NativeAdCard';
import { useRemotePopular, useVisibleTools } from '../remote/useTools';
import { remote, useRemote } from '../remote/remote';
import { useScreenState } from '../navigation/nav';
import { getPosts, Post } from '../api/wp';
import { categoryUsage, dailyBytes, popularTools, recentTools, totals } from '../store/derive';
import { formatBytes } from '../store/files';
import { useStore } from '../store/store';
import { activityFiles } from '../store/activity';
import { openRecord } from '../lib/openFile';
import { useFileActions } from '../components/FileActions';
import { ActivityTab } from '../navigation/types';
import { glass, brand, catColor, Theme } from '../theme';
import { type } from '../typography';
import Appear from '../components/Appear';
import { useCells } from '../lib/useCells';
import { quickMode } from '../lib/quickMode';
import PullRefresh from '../components/PullRefresh';
import { tr } from '../i18n/i18n';
import { FestivalBanner } from '../festival/Festival';
import Backdrop from '../components/Backdrop';
import TourTarget from '../tour/TourTarget';
import { registerScroller } from '../tour/tour';

/** A soft circle that drifts very slowly in the hero (endless, UI thread; still when reduced motion is on). */
function Blob({ size, color, x, y, dx, dy, ms }: { size: number; color: string; x: number; y: number; dx: number; dy: number; ms: number }) {
  const t = useSharedValue(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (reduced) return;
    t.value = withRepeat(withSequence(withTiming(1, { duration: ms, easing: Easing.inOut(Easing.sin) }), withTiming(0, { duration: ms, easing: Easing.inOut(Easing.sin) })), -1);
  }, [t, ms, reduced]);
  const s = useAnimatedStyle(() => ({ transform: [{ translateX: dx * t.value }, { translateY: dy * t.value }, { scale: 1 + 0.04 * t.value }] }));
  return <Animated.View style={[styles.blob, { width: size, height: size, borderRadius: size / 2, backgroundColor: color, left: x, top: y }, s]} />;
}

function Skeleton({ theme }: { theme: Theme }) {
  const o = useSharedValue(0.5);
  useEffect(() => {
    o.value = withRepeat(withTiming(1, { duration: 700 }), -1, true);
  }, [o]);
  const s = useAnimatedStyle(() => ({ opacity: o.value }));
  return (
    <Animated.View style={[styles.post, glass(theme), s]}>
      <View style={[styles.postImg, { backgroundColor: theme.surface2 }]} />
      <View style={styles.postBody}>
        <View style={[styles.skLine, styles.w90, { backgroundColor: theme.surface2 }]} />
        <View style={[styles.skLine, styles.w60, { backgroundColor: theme.surface2 }]} />
      </View>
    </Animated.View>
  );
}

/** The website homepage's quick links (only those switched on are shown). */
const QUICK = ['merge', 'compress', 'pdf2word', 'sign', 'jpg2pdf', 'aadhaar'];
/** 1.2.4: their own icons in the quick-tools grid (others use their category's icon). */
const QUICK_ICON: Record<string, IconName> = { merge: 'merge', compress: 'compress', pdf2word: 'word', sign: 'sign', jpg2pdf: 'image', aadhaar: 'idcard' };

export default function HomeScreen({ theme }: { theme: Theme }) {
  const [showActions, actionSheet] = useFileActions(theme);
  const nav = useNavigation();
  const { width: screenW, fontScale } = useWindowDimensions();
  const quickGrid = useCells(screenW >= 600 ? 3 : 2, 8); // quick tools: 2 per row on phones, 3 on wide screens
  const scrollY = useSharedValue(0);
  useHeaderScroll(scrollY);
  const onScroll = useAnimatedScrollHandler(e => {
    scrollY.value = e.contentOffset.y;
    headerScroll.value = e.contentOffset.y;
  });
  // 1.5: the app tour scrolls Home to the part it explains (Categories)
  const scrollRef = useRef<React.ComponentRef<typeof Animated.ScrollView>>(null);
  useEffect(() => registerScroller({ scrollTo: y => scrollRef.current?.scrollTo({ y, animated: true }), y: () => scrollY.value }), [scrollY]);
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [postsError, setPostsError] = useState(false);

  const load = useCallback(() => {
    setPostsError(false);
    setPosts(null);
    getPosts(1, 3).then(setPosts).catch(() => setPostsError(true));
  }, []);
  useEffect(load, [load]);

  const events = useStore(st => st.events);
  const files = useStore(st => st.files);
  const config = useRemote(s => s.config);
  const tools = useVisibleTools();
  const remotePopular = useRemotePopular();
  const recent = useMemo(() => recentTools(events), [events, config]); // eslint-disable-line react-hooks/exhaustive-deps
  const own = useMemo(() => popularTools(events), [events, config]); // eslint-disable-line react-hooks/exhaustive-deps
  // Popular tools chosen in App Center (if any) are shown to everyone; otherwise the person's own most-used.
  const popular = remotePopular ? { tools: remotePopular, personal: false } : own;
  const cats = useMemo(() => CATEGORIES.map(c => ({ ...c, count: tools.filter(t => t.cat === c.id).length })).filter(c => c.count > 0), [tools]);
  const deviceCount = tools.filter(t => t.exec !== 'server').length;
  // the website's quick links under the search field
  const quick = useMemo(() => QUICK.map(id => tools.find(t => t.id === id)).filter((t): t is NonNullable<typeof t> => !!t), [tools]);
  // narrow tiles: the icon sits above the name, so the name gets the whole width;
  // 'one': a name's longest word would not fit even then (small screen, large text), so one tile per row
  const quickLayout = quickMode(quickGrid.width, quick.map(q => tr(q.name)), fontScale);
  // Scanner can be switched off in App Center → Navigation: then its Home button goes too
  const scannerOn = useScreenState('scanner') === 'on';
  const promo = config?.promo ?? null;
  const byCat = useMemo(() => categoryUsage(events), [events]);
  const week = useMemo(() => dailyBytes(events), [events]);
  const sum = useMemo(() => totals(events), [events]);
  const [tab, setTab] = useState<ActivityTab>('downloaded');
  const lists = useMemo(() => activityFiles(files), [files]);

  const openTool = (id: string) => nav.navigate('Tool', { id });
  const section = (title: string, action?: { label: string; onPress: () => void }) => (
    <View style={styles.secHead}>
      <Text style={[type.section, { color: theme.ink }]} accessibilityRole="header">
        {title}
      </Text>
      {action && (
        <Text style={[styles.secLink, { color: theme.link }]} onPress={action.onPress} accessibilityRole="link">
          {action.label}
        </Text>
      )}
    </View>
  );

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <PullRefresh theme={theme} onRefresh={() => remote.refresh(true)} scrollY={scrollY}>
        <Animated.ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={16} contentContainerStyle={styles.content}>
        {/* Festival theme (App Center → Festival Themes) */}
        <FestivalBanner theme={theme} />

        {/* Hero: the website's homepage hero (headline, search, quick tools), then the main buttons */}
        <View style={[styles.hero, glass(theme)]}>
          <Blob size={190} color={theme.accent} x={230} y={-90} dx={-10} dy={8} ms={7000} />
          <Blob size={120} color={brand.blue} x={-50} y={190} dx={12} dy={-6} ms={8000} />
          <Appear text delay={150} duration={500} style={[styles.kicker, { color: theme.accentInk }]}>
            FREE · NO SIGN-UP · PRIVATE
          </Appear>
          <Appear text delay={250} duration={550} style={[styles.heroTitle, { color: theme.ink }]}>
            Free PDF tools, done in seconds.
          </Appear>
          <Appear text delay={350} duration={550} style={[styles.heroText, { color: theme.ink2 }]}>
            {tr('Merge, compress, convert, sign and edit PDFs and images. {total} free tools, and {device} of them run right on your phone, so your files never leave it.', { total: tools.length, device: deviceCount })}
          </Appear>
          <TourTarget id="search">
            <PressableScale
              scaleTo={0.98}
              onPress={() => nav.navigate('Tabs', { screen: 'Tools', params: { focus: Date.now() } })}
              accessibilityRole="search"
              accessibilityLabel={tr('Search tools')}
              style={[styles.search, { backgroundColor: theme.bg, borderColor: theme.line }]}>
              <Icon name="search" size={20} color={theme.muted} />
              <Text style={[styles.searchText, { color: theme.muted }]} numberOfLines={1}>
                What do you want to do? Try “compress pdf”
              </Text>
            </PressableScale>
          </TourTarget>
          <Rows columns={quickLayout === 'one' ? 1 : screenW >= 600 ? 3 : 2} gap={8} style={styles.quickBox} onLayout={quickGrid.onLayout}>
            {quick.map((t, i) => {
              const c = catColor(t.cat, theme);
              const narrow = quickLayout === 'narrow';
              return (
                <Appear key={t.id} delay={420 + i * 55} duration={380} style={styles.fill}>
                  <PressableScale
                    onPress={() => openTool(t.id)}
                    accessibilityRole="button"
                    accessibilityLabel={tr(t.name)}
                    style={[styles.quickTile, narrow && styles.quickTileNarrow, { backgroundColor: theme.bg, borderColor: theme.line }]}>
                    <View style={[styles.quickIcon, { backgroundColor: c + '1F' }]}>
                      <Icon name={QUICK_ICON[t.id] ?? (t.cat as IconName)} size={19} color={c} />
                    </View>
                    <Text style={[styles.quickText, { color: theme.ink }]} numberOfLines={2}>
                      {t.name}
                    </Text>
                  </PressableScale>
                </Appear>
              );
            })}
          </Rows>
          <View style={styles.trust}>
            <Icon name="shield" size={16} color={theme.accentInk} />
            <Text style={[type.caption, { color: theme.muted }]}>No sign-up. No watermark. Free to use.</Text>
          </View>
        </View>

        <Appear delay={450} duration={550} style={styles.heroBtns}>
          <PressableScale
            onPress={() => nav.navigate('Tabs', { screen: 'Tools', params: { cat: 'all' } })}
            accessibilityRole="button"
            style={[styles.btn, styles.btnWide, { backgroundColor: theme.accent }]}>
            <Icon name="grid" size={18} color={theme.onAccent} width={2.3} />
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.btnText, { color: theme.onAccent }]}>Browse by tools</Text>
          </PressableScale>
          <View style={styles.btnPair}>
            <PressableScale onPress={() => nav.navigate('Activity', { tab: 'downloaded' })} accessibilityRole="button" style={[styles.btn, styles.btnGhost, styles.flex, { borderColor: theme.line, backgroundColor: theme.surface }]}>
              <Icon name="download" size={18} color={theme.ink} width={2.2} />
              <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.btnText, { color: theme.ink }]}>Downloads</Text>
            </PressableScale>
            {scannerOn && (
              <PressableScale onPress={() => nav.navigate('Tabs', { screen: 'Scanner' })} accessibilityRole="button" style={[styles.btn, styles.btnGhost, styles.flex, { borderColor: theme.line, backgroundColor: theme.surface }]}>
                <Icon name="scan" size={18} color={theme.ink} width={2.2} />
                <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={[styles.btnText, { color: theme.ink }]}>Scanner</Text>
              </PressableScale>
            )}
          </View>
        </Appear>

        {/* Announcement, update available, notifications (App Center) */}
        <HomeBanners theme={theme} />

        {/* Recently used (from this phone's history) */}
        {recent.length > 0 && (
          <>
            {section('Recently used')}
            <FlatList
              horizontal
              data={recent}
              keyExtractor={t => t.id}
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.carousel}
              style={styles.carouselOuter}
              renderItem={({ item }) => <ToolChip tool={item} theme={theme} onPress={() => openTool(item.id)} />}
            />
          </>
        )}

        {/* Categories (1.5: one block, so the app tour can light it up) */}
        <TourTarget id="categories" style={styles.tourBlock}>
        {section('Categories')}
        <Rows columns={2} gap={10}>
          {cats.map((c, i) => {
            const col = catColor(c.id, theme);
            return (
              <Appear key={c.id} delay={200 + i * 60} duration={420} style={styles.fill}>
                <PressableScale
                  onPress={() => nav.navigate('Tabs', { screen: 'Tools', params: { cat: c.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={`${tr(c.name)}, ${tr(c.count === 1 ? '1 tool' : '{n} tools', { n: c.count })}`}
                  style={[styles.cat, glass(theme)]}>
                  <View style={[styles.catIcon, { backgroundColor: col + '1F' }]}>
                    <Icon name={c.id as IconName} size={22} color={col} />
                  </View>
                  <Text style={[styles.catName, { color: theme.ink }]} numberOfLines={1}>
                    {c.name}
                  </Text>
                  <Text style={[styles.catCount, { color: theme.muted }]}>{tr(c.count === 1 ? '1 tool' : '{n} tools', { n: c.count })}</Text>
                </PressableScale>
              </Appear>
            );
          })}
        </Rows>
        </TourTarget>

        {/* Ad: one native card between Categories and Popular tools (App Center → Ads) */}
        <NativeAdCard theme={theme} />

        {/* Popular */}
        {section(popular.personal ? 'Your most used tools' : 'Popular tools', { label: 'See all', onPress: () => nav.navigate('Tabs', { screen: 'Tools', params: { cat: 'all' } }) })}
        <FlatList
          horizontal
          data={popular.tools}
          keyExtractor={t => t.id}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.carousel}
          style={styles.carouselOuter}
          renderItem={({ item }) => <ToolChip tool={item} theme={theme} onPress={() => openTool(item.id)} />}
        />

        {/* Your files: Downloaded / Opened / Processed */}
        {section('Your files', { label: 'See all', onPress: () => nav.navigate('Activity', { tab }) })}
        <Segmented
          theme={theme}
          value={tab}
          onChange={setTab}
          items={[
            { id: 'downloaded', label: 'Downloaded', count: lists.downloaded.length },
            { id: 'opened', label: 'Opened', count: lists.opened.length },
            { id: 'processed', label: 'Processed', count: lists.processed.length },
          ]}
        />
        {lists[tab].length === 0 ? (
          <View style={[styles.empty, glass(theme)]}>
            <Icon name={tab === 'opened' ? 'clock' : tab === 'downloaded' ? 'download' : 'check'} size={22} color={theme.muted} />
            <Text style={[type.bodySm, styles.flex, { color: theme.muted }]}>
              {tab === 'downloaded'
                ? 'Files you download from a tool show up here.'
                : tab === 'opened'
                  ? 'Files you open from Fileora show up here.'
                  : 'Files you merge, compress or convert in the app show up here.'}
            </Text>
          </View>
        ) : (
          lists[tab].slice(0, 3).map(f => (
            <FileRow key={f.id} file={f} theme={theme} when={tab === 'opened' ? 'opened' : 'created'} onPress={() => openRecord(f)} onMore={() => showActions(f)} />
          ))
        )}

        {/* Usage, from this phone's history only */}
        {section('Your activity')}
        <View style={[styles.card, glass(theme)]}>
          {sum.tasks === 0 && byCat.length === 0 ? (
            <View style={styles.emptyChart}>
              <Icon name="pulse" size={26} color={theme.muted} />
              <Text style={[type.heading, { color: theme.ink }]}>No activity yet</Text>
              <Text style={[type.bodySm, styles.centerText, { color: theme.muted }]}>
                Use a tool and your charts appear here. They come from the history kept on this phone.
              </Text>
            </View>
          ) : (
            <>
              <Text style={[type.overline, { color: theme.muted }]}>TOOLS USED, BY CATEGORY</Text>
              {byCat.length > 0 ? (
                <UsageDonut data={byCat} theme={theme} />
              ) : (
                <Text style={[type.bodySm, { color: theme.muted }]}>No tools opened yet.</Text>
              )}
              <View style={[styles.divider, { backgroundColor: theme.line }]} />
              <View style={styles.statRow}>
                <Text style={[type.overline, styles.flex, { color: theme.muted }]}>PROCESSED, LAST 7 DAYS</Text>
                <Text style={[type.heading, { color: theme.ink }]}>{formatBytes(week.reduce((a, d) => a + d.bytes, 0))}</Text>
              </View>
              <WeekBars data={week} theme={theme} />
              <Text style={[type.caption, { color: theme.muted }]}>
                All time: {sum.tasks} {sum.tasks === 1 ? 'file' : 'files'} done · {formatBytes(sum.bytes)}
              </Text>
            </>
          )}
        </View>

        {/* Promotions (App Center → Promotions) */}
        {promo && (
          <Appear delay={300} duration={450}>
            <PressableScale
              scaleTo={0.98}
              onPress={() => nav.navigate('Promo')}
              accessibilityRole="button"
              style={[styles.promo, theme.dark ? styles.promoDark : styles.promoLight]}>
              <View style={[styles.catIcon, { backgroundColor: brand.green }]}>
                <Icon name="party" size={22} color="#fff" />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.promoTitle, { color: theme.ink }]} numberOfLines={1}>
                  {promo.title}
                </Text>
                <Text style={[styles.promoText, { color: theme.ink2 }]} numberOfLines={2}>
                  {promo.intro || promo.items[0].title}
                </Text>
              </View>
              <Icon name="chevron" size={20} color={theme.ink2} />
            </PressableScale>
          </Appear>
        )}

        {/* Blog */}
        {section('From the blog', { label: 'All posts', onPress: () => nav.navigate('Blog') })}
        {posts === null && !postsError && [0, 1].map(i => <Skeleton key={i} theme={theme} />)}
        {postsError && (
          <Text style={[styles.err, { color: theme.muted }]} onPress={load}>
            Posts couldn’t load. <Text style={{ color: theme.link }}>Try again</Text>
          </Text>
        )}
        {posts?.map((p, i) => (
          <Appear key={p.id} delay={i * 80} duration={400}>
            <PressableScale
              scaleTo={0.98}
              onPress={() => nav.navigate('Web', { url: p.link, title: 'Blog' })}
              accessibilityRole="link"
              accessibilityLabel={p.title}
              style={[styles.post, glass(theme)]}>
              {p.image ? <Image source={{ uri: p.image }} style={styles.postImg} /> : <View style={[styles.postImg, { backgroundColor: theme.surface2 }]} />}
              <View style={styles.postBody}>
                <Text style={[styles.postTitle, { color: theme.ink }]} numberOfLines={3}>
                  {p.title}
                </Text>
                <Text style={[styles.postDate, { color: theme.muted }]}>
                  {new Date(p.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                </Text>
              </View>
            </PressableScale>
          </Appear>
        ))}
        </Animated.ScrollView>
      </PullRefresh>
      {actionSheet}
      {/* Daily Update (App Center → Promotions): a card above the bottom bar, never blocking */}
      <DailyPopup theme={theme} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, paddingBottom: 32, gap: 14 },
  tourBlock: { gap: 14 },
  hero: { borderWidth: 1, borderRadius: 24, padding: 18, paddingTop: 20, overflow: 'hidden', gap: 12 },
  blob: { position: 'absolute', opacity: 0.16 },
  kicker: { fontSize: 11.5, fontWeight: '800', letterSpacing: 1.1 },
  heroTitle: { fontSize: 30, lineHeight: 33, fontWeight: '800', letterSpacing: -0.8, maxWidth: '96%' },
  heroText: { fontSize: 14.5, lineHeight: 21 },
  heroBtns: { gap: 10 },
  btnPair: { flexDirection: 'row', gap: 10 },
  btn: { minHeight: 48, paddingHorizontal: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  btnWide: { alignSelf: 'stretch' },
  btnText: { fontSize: 14.5, fontWeight: '800', flexShrink: 1 },
  btnGhost: { borderWidth: 1 },
  search: { flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderRadius: 16, paddingHorizontal: 16, minHeight: 54 },
  searchText: { fontSize: 15, flexShrink: 1 },
  quickTile: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 56, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 14, borderWidth: 1 },
  quickTileNarrow: { flexDirection: 'column', alignItems: 'flex-start', gap: 6, paddingVertical: 10 },
  quickIcon: { width: 34, height: 34, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  quickText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', flexShrink: 1 },
  trust: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  secHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: 6 },
  secLink: { fontSize: 14, fontWeight: '700', padding: 4 },
  fill: { flex: 1 },
  quickBox: { alignSelf: 'stretch' },
  cat: { flex: 1, borderWidth: 1, borderRadius: 18, padding: 14, gap: 4 },
  catIcon: { width: 42, height: 42, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginBottom: 4 },
  catName: { fontSize: 14.5, fontWeight: '800' },
  catCount: { fontSize: 12.5, fontWeight: '600' },
  carouselOuter: { marginHorizontal: -16 },
  carousel: { paddingHorizontal: 16, gap: 10 },
  promo: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 18, padding: 14 },
  promoTitle: { fontSize: 16, fontWeight: '800' },
  promoText: { fontSize: 13.5, lineHeight: 19, marginTop: 2 },
  post: { flexDirection: 'row', borderWidth: 1, borderRadius: 18, overflow: 'hidden', minHeight: 96 },
  postImg: { width: 112, minHeight: 96 },
  postBody: { flex: 1, padding: 12, gap: 6, justifyContent: 'center' },
  postTitle: { fontSize: 14.5, fontWeight: '700', lineHeight: 20 },
  postDate: { fontSize: 12.5, fontWeight: '600' },
  skLine: { height: 12, borderRadius: 6 },
  w90: { width: '90%' },
  w60: { width: '60%' },
  promoLight: { backgroundColor: '#E3F7EC', borderColor: '#BDE9D2' },
  promoDark: { backgroundColor: '#0F3B2A', borderColor: '#1C5C42' },
  err: { fontSize: 14.5, textAlign: 'center', padding: 8 },
  empty: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderRadius: 16, padding: 14 },
  card: { borderWidth: 1, borderRadius: 20, padding: 16, gap: 12 },
  emptyChart: { alignItems: 'center', gap: 6, paddingVertical: 10 },
  centerText: { textAlign: 'center' },
  divider: { height: StyleSheet.hairlineWidth },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
});
