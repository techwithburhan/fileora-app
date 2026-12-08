import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Image, StyleSheet, View } from 'react-native';
import Text from '../i18n/Text';
import Animated from 'react-native-reanimated';
import { useNavigation } from '@react-navigation/native';
import StackHeader from '../components/StackHeader';
import PressableScale from '../components/PressableScale';
import { getPosts, Post } from '../api/wp';
import { glass, brand, Theme } from '../theme';
import Appear from '../components/Appear';
import PullRefresh from '../components/PullRefresh';
import { remote } from '../remote/remote';
import Backdrop from '../components/Backdrop';

export default function BlogScreen({ theme }: { theme: Theme }) {
  const nav = useNavigation();
  const [posts, setPosts] = useState<Post[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);
  const [end, setEnd] = useState(false);
  const [error, setError] = useState(false);

  /** Returns an error text when the posts couldn't be fetched (pull-to-refresh shows it). */
  const load = useCallback(async (p: number, replace: boolean, fresh = false): Promise<string | null> => {
    setError(false);
    try {
      const next = await getPosts(p, 10, fresh);
      setPosts(old => (replace ? next : [...old, ...next.filter(n => !old.some(o => o.id === n.id))]));
      setPage(p);
      setEnd(next.length < 10);
      return null;
    } catch (e) {
      // WordPress answers 400 past the last page
      if (String(e).includes('400')) setEnd(true);
      else setError(true);
      return String(e).includes('400') ? null : 'posts: ' + String(e);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load(1, true);
  }, [load]);

  return (
    <View style={[styles.flex, { backgroundColor: theme.bg }]}>
      <Backdrop theme={theme} />
      <StackHeader title="Blog" theme={theme} onBack={() => nav.goBack()} />
      <PullRefresh theme={theme} onRefresh={() => Promise.all([load(1, true, true), remote.refresh(true)])}>
        <Animated.FlatList
        data={posts}
        keyExtractor={p => String(p.id)}
        contentContainerStyle={styles.content}
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (!loading && !end && !error && posts.length) {
            setLoading(true);
            load(page + 1, false);
          }
        }}
        ListFooterComponent={
          loading ? (
            <ActivityIndicator color={brand.green} style={styles.footer} />
          ) : error ? (
            <Text style={[styles.err, { color: theme.muted }]} onPress={() => load(posts.length ? page + 1 : 1, !posts.length)}>
              Posts couldn’t load. <Text style={{ color: theme.link }}>Try again</Text>
            </Text>
          ) : undefined
        }
        renderItem={({ item, index }) => (
          <Appear delay={(index % 10) * 50} duration={400}>
            <PressableScale
              scaleTo={0.98}
              onPress={() => nav.navigate('Web', { url: item.link, title: 'Blog' })}
              accessibilityRole="link"
              accessibilityLabel={item.title}
              style={[styles.card, glass(theme)]}>
              {item.image ? (
                <Image source={{ uri: item.image }} style={[styles.img, { backgroundColor: theme.surface2 }]} resizeMode="cover" />
              ) : null}
              <View style={styles.body}>
                <Text style={[styles.date, { color: theme.muted }]}>
                  {new Date(item.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}
                </Text>
                <Text style={[styles.postTitle, { color: theme.ink }]}>{item.title}</Text>
                {item.excerpt ? (
                  <Text style={[styles.excerpt, { color: theme.ink2 }]} numberOfLines={3}>
                    {item.excerpt}
                  </Text>
                ) : null}
              </View>
            </PressableScale>
          </Appear>
        )}
        />
      </PullRefresh>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: 16, gap: 14, paddingBottom: 28 },
  card: { borderWidth: 1, borderRadius: 20, overflow: 'hidden' },
  img: { width: '100%', aspectRatio: 16 / 9 },
  body: { padding: 14, gap: 6 },
  date: { fontSize: 12.5, fontWeight: '700' },
  postTitle: { fontSize: 17, lineHeight: 23, fontWeight: '800' },
  excerpt: { fontSize: 14, lineHeight: 20 },
  footer: { marginVertical: 20 },
  err: { textAlign: 'center', fontSize: 14.5, padding: 16 },
});
