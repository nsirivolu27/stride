import React from 'react';
import { Alert, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { personalityMeta, useStride } from '@/context/StrideContext';
import { Eyebrow } from '@/components/ui';
import { formatClock, formatDate, formatDistance, formatPace, formatTime } from '@/lib/format';

export default function SessionDetail() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { history, deleteSession, settings } = useStride();
  const s = history.find((h) => h.id === id);

  if (!s) {
    return (
      <View style={[styles.center, { backgroundColor: c.background }]}>
        <Feather name="wind" size={28} color={c.mutedForeground} />
        <Text style={[styles.missing, { color: c.foreground }]}>This session is gone</Text>
        <Pressable testID="detail-back" onPress={() => router.back()}>
          <Text style={{ color: c.primary, fontFamily: 'Inter_600SemiBold', marginTop: 10 }}>Back to history</Text>
        </Pressable>
      </View>
    );
  }

  const confirmDelete = () => {
    const run = async () => {
      try {
        await deleteSession(s.id);
        router.back();
      } catch {
        Alert.alert('Could not delete session', 'Your session is still saved. Please try again.');
      }
    };
    if (Platform.OS === 'web') {
      if ((globalThis as unknown as { confirm: (m: string) => boolean }).confirm('Delete this session?')) run();
      return;
    }
    Alert.alert('Delete session?', 'This removes it from this phone for good.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: run },
    ]);
  };

  const u = settings.units;
  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={{ padding: 20, paddingBottom: insets.bottom + (Platform.OS === 'web' ? 34 : 0) + 40, gap: 16 }}
    >
      <View style={[styles.hero, { backgroundColor: c.night }]}>
        <Eyebrow color={c.nightMuted}>
          {s.mode === 'run' ? 'Run' : 'Walk'} with {personalityMeta[s.personality].name}
        </Eyebrow>
        <Text style={[styles.date, { color: c.nightText }]}>{formatDate(s.startedAt)}</Text>
        <Text style={[styles.time, { color: c.nightMuted }]}>
          {formatTime(s.startedAt)} to {formatTime(s.endedAt)}
        </Text>
        <View style={styles.stats}>
          <Stat label="Time" value={formatClock(s.elapsedSeconds)} color={c.nightText} muted={c.nightMuted} />
          <Stat label={u} value={formatDistance(s.distanceMeters, u)} color={c.accent} muted={c.nightMuted} />
          <Stat label={`min/${u}`} value={formatPace(s.distanceMeters, s.elapsedSeconds, u)} color={c.nightText} muted={c.nightMuted} />
        </View>
        {s.distanceMeters == null ? (
          <Text style={[styles.note, { color: c.nightMuted }]}>
            {s.gpsStatus === 'denied' ? 'Location was off, so only time was recorded.' : 'GPS was unavailable, so only time was recorded.'}
          </Text>
        ) : null}
      </View>

      <Eyebrow>What we said</Eyebrow>
      {s.conversation.length === 0 ? (
        <Text style={[styles.quiet, { color: c.mutedForeground }]}>A quiet one. No words exchanged.</Text>
      ) : (
        s.conversation.map((l, i) => (
          <View
            key={i}
            style={[
              styles.bubble,
              l.role === 'assistant'
                ? { backgroundColor: c.card, borderColor: c.border, alignSelf: 'flex-start' }
                : { backgroundColor: c.secondary, borderColor: c.secondary, alignSelf: 'flex-end' },
            ]}
          >
            <Text style={[styles.bubbleText, { color: c.foreground }]}>{l.content}</Text>
          </View>
        ))
      )}

      <Pressable
        testID="delete-session"
        onPress={confirmDelete}
        style={({ pressed }) => [styles.del, { borderColor: c.destructive, opacity: pressed ? 0.7 : 1 }]}
      >
        <Feather name="trash-2" size={16} color={c.destructive} />
        <Text style={[styles.delText, { color: c.destructive }]}>Delete session</Text>
      </Pressable>
    </ScrollView>
  );
}

function Stat({ label, value, color, muted }: { label: string; value: string; color: string; muted: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={[styles.statVal, { color }]}>{value}</Text>
      <Text style={[styles.statLbl, { color: muted }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8 },
  missing: { fontFamily: 'Inter_700Bold', fontSize: 18 },
  hero: { borderRadius: 26, padding: 22 },
  date: { fontFamily: 'Inter_700Bold', fontSize: 30, letterSpacing: -1, marginTop: 6 },
  time: { fontFamily: 'Inter_500Medium', fontSize: 14, marginTop: 2 },
  stats: { flexDirection: 'row', marginTop: 24 },
  statVal: { fontFamily: 'Inter_700Bold', fontSize: 26, letterSpacing: -0.6, fontVariant: ['tabular-nums'] },
  statLbl: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 2 },
  note: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 14 },
  quiet: { fontFamily: 'Inter_400Regular', fontSize: 14 },
  bubble: { maxWidth: '86%', padding: 12, borderRadius: 16, borderWidth: 1 },
  bubbleText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21 },
  del: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, padding: 14, borderRadius: 999, borderWidth: 1, marginTop: 12 },
  delText: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
});
