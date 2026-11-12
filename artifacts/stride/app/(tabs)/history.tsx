import React from 'react';
import { FlatList, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { useStride } from '@/context/StrideContext';
import { Eyebrow, tap } from '@/components/ui';
import { formatClock, formatDate, formatDistance, formatTime } from '@/lib/format';

export default function HistoryScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { history, settings, ready } = useStride();
  const topPad = Platform.OS === 'web' ? 67 : insets.top;

  const totalSec = history.reduce((a, h) => a + h.elapsedSeconds, 0);
  const totalM = history.reduce((a, h) => a + (h.distanceMeters ?? 0), 0);

  return (
    <FlatList
      style={{ flex: 1, backgroundColor: c.background }}
      data={history}
      keyExtractor={(i) => i.id}
      contentContainerStyle={{ paddingTop: topPad + 16, paddingBottom: insets.bottom + 120, paddingHorizontal: 20, flexGrow: 1 }}
      ListHeaderComponent={
        <View style={{ marginBottom: 20 }}>
          <Eyebrow>History</Eyebrow>
          <Text style={[styles.title, { color: c.foreground }]}>Miles we shared</Text>
          {history.length > 0 ? (
            <View style={[styles.totals, { backgroundColor: c.night }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.totNum, { color: c.nightText }]}>{history.length}</Text>
                <Text style={[styles.totLbl, { color: c.nightMuted }]}>sessions</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.totNum, { color: c.accent }]}>{formatDistance(totalM, settings.units)}</Text>
                <Text style={[styles.totLbl, { color: c.nightMuted }]}>{settings.units} tracked</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.totNum, { color: c.nightText }]}>{formatClock(totalSec)}</Text>
                <Text style={[styles.totLbl, { color: c.nightMuted }]}>time out</Text>
              </View>
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        ready ? (
          <View style={styles.empty}>
            <View style={styles.emptyArt}>
              <View style={[styles.sun, { backgroundColor: c.accent }]} />
              <View style={[styles.hill, { backgroundColor: c.secondary }]} />
              <View style={[styles.path, { backgroundColor: c.primary }]} />
            </View>
            <Text style={[styles.emptyTitle, { color: c.foreground }]}>The road is still blank</Text>
            <Text style={[styles.emptyText, { color: c.mutedForeground }]}>
              Finish your first session and it lands here, with the time, the distance, and what we talked about.
            </Text>
            <Pressable
              testID="history-empty-start"
              onPress={() => {
                tap();
                router.push('/session');
              }}
              style={({ pressed }) => [styles.emptyBtn, { backgroundColor: c.primary, opacity: pressed ? 0.85 : 1 }]}
            >
              <Text style={[styles.emptyBtnText, { color: c.primaryForeground }]}>Head out now</Text>
            </Pressable>
          </View>
        ) : (
          <View style={{ gap: 12 }}>
            {[0, 1, 2].map((i) => (
              <View key={i} style={[styles.skel, { backgroundColor: c.muted }]} />
            ))}
          </View>
        )
      }
      ItemSeparatorComponent={() => <View style={{ height: 10 }} />}
      renderItem={({ item }) => (
        <Pressable
          testID={`history-item-${item.id}`}
          onPress={() => {
            tap();
            router.push({ pathname: '/history/[id]', params: { id: item.id } });
          }}
          style={({ pressed }) => [
            styles.row,
            { backgroundColor: c.card, borderColor: c.border, transform: [{ scale: pressed ? 0.98 : 1 }] },
          ]}
        >
          <View style={[styles.badge, { backgroundColor: item.mode === 'run' ? c.primary : c.secondary }]}>
            <Feather name={item.mode === 'run' ? 'zap' : 'sun'} size={18} color={item.mode === 'run' ? c.primaryForeground : c.secondaryForeground} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.rowTitle, { color: c.foreground }]}>
              {item.mode === 'run' ? 'Run' : 'Walk'} · {formatDate(item.startedAt)}
            </Text>
            <Text style={[styles.rowSub, { color: c.mutedForeground }]}>
              {formatTime(item.startedAt)} ·{' '}
              {item.distanceMeters == null ? 'distance unavailable' : `${formatDistance(item.distanceMeters, settings.units)} ${settings.units}`}
            </Text>
          </View>
          <Text style={[styles.rowTime, { color: c.foreground }]}>{formatClock(item.elapsedSeconds)}</Text>
          <Feather name="chevron-right" size={18} color={c.mutedForeground} />
        </Pressable>
      )}
    />
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: 'Inter_700Bold', fontSize: 32, letterSpacing: -1.1, marginTop: 6 },
  totals: { flexDirection: 'row', borderRadius: 22, padding: 18, marginTop: 18 },
  totNum: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.5, fontVariant: ['tabular-nums'] },
  totLbl: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, borderWidth: 1 },
  badge: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  rowSub: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  rowTime: { fontFamily: 'Inter_700Bold', fontSize: 16, fontVariant: ['tabular-nums'] },
  empty: { alignItems: 'center', paddingTop: 30, paddingHorizontal: 16 },
  emptyArt: { width: 200, height: 130, overflow: 'hidden', borderRadius: 24, marginBottom: 24 },
  sun: { position: 'absolute', width: 70, height: 70, borderRadius: 35, top: 22, left: 65 },
  hill: { position: 'absolute', width: 320, height: 200, borderRadius: 160, top: 70, left: -60 },
  path: { position: 'absolute', width: 8, height: 90, borderRadius: 4, top: 80, left: 96, transform: [{ rotate: '18deg' }] },
  emptyTitle: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.6 },
  emptyText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 8 },
  emptyBtn: { marginTop: 22, paddingHorizontal: 22, paddingVertical: 14, borderRadius: 999 },
  emptyBtnText: { fontFamily: 'Inter_700Bold', fontSize: 15 },
  skel: { height: 72, borderRadius: 18 },
});
