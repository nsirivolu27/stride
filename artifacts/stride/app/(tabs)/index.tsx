import React, { useEffect } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useColors } from '@/hooks/useColors';
import { personalityMeta, useStride, type Mode, type Personality } from '@/context/StrideContext';
import { Card, Chip, Eyebrow, Notice, ToggleRow, tap } from '@/components/ui';

function greeting() {
  const h = new Date().getHours();
  if (h < 5) return 'Still dark out.';
  if (h < 11) return 'Morning. Shoes on?';
  if (h < 17) return 'Afternoon legs.';
  if (h < 21) return 'Golden hour miles.';
  return 'Late loop tonight?';
}

export default function HomeScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings, updateSettings, history } = useStride();
  const topPad = Platform.OS === 'web' ? 67 : insets.top;

  const breathe = useSharedValue(0);
  useEffect(() => {
    breathe.value = withRepeat(withTiming(1, { duration: 2400, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [breathe]);
  const ringStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + breathe.value * 0.08 }],
    opacity: 0.35 - breathe.value * 0.2,
  }));

  const modes: { key: Mode; label: string; sub: string; icon: keyof typeof Feather.glyphMap }[] = [
    { key: 'run', label: 'Run', sub: 'Pace and push', icon: 'zap' },
    { key: 'walk', label: 'Walk', sub: 'Stroll and talk', icon: 'sun' },
  ];

  const weekCount = history.filter((h) => Date.now() - new Date(h.startedAt).getTime() < 7 * 86400000).length;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={{ paddingTop: topPad + 16, paddingBottom: insets.bottom + 120, paddingHorizontal: 20 }}
      showsVerticalScrollIndicator={false}
    >
      <Eyebrow>Stride</Eyebrow>
      <Text style={[styles.hero, { color: c.foreground }]}>{greeting()}</Text>
      <Text style={[styles.sub, { color: c.mutedForeground }]}>
        {weekCount > 0
          ? `${weekCount} outing${weekCount === 1 ? '' : 's'} together this week. Let's add one.`
          : "Someone to talk to for the whole way. Pick a pace and we'll go."}
      </Text>

      <View style={styles.modeRow}>
        {modes.map((m) => {
          const active = settings.mode === m.key;
          return (
            <Pressable
              key={m.key}
              testID={`mode-${m.key}`}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              onPress={() => {
                tap();
                updateSettings({ mode: m.key });
              }}
              style={({ pressed }) => [
                styles.modeCard,
                {
                  backgroundColor: active ? c.night : c.card,
                  borderColor: active ? c.night : c.border,
                  transform: [{ scale: pressed ? 0.97 : 1 }],
                },
              ]}
            >
              <Feather name={m.icon} size={20} color={active ? c.accent : c.mutedForeground} />
              <Text style={[styles.modeLabel, { color: active ? c.nightText : c.foreground }]}>{m.label}</Text>
              <Text style={[styles.modeSub, { color: active ? c.nightMuted : c.mutedForeground }]}>{m.sub}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.startWrap}>
        <Animated.View style={[styles.startRing, { borderColor: c.primary }, ringStyle]} />
        <Pressable
          testID="start-session"
          accessibilityRole="button"
          accessibilityLabel={`Start ${settings.mode}`}
          onPress={() => {
            tap();
            router.push('/session');
          }}
          style={({ pressed }) => [{ transform: [{ scale: pressed ? 0.95 : 1 }] }]}
        >
          <LinearGradient colors={[c.accent, c.primary]} start={{ x: 0.1, y: 0 }} end={{ x: 0.9, y: 1 }} style={styles.startBtn}>
            <Text style={[styles.startText, { color: c.primaryForeground }]}>Start</Text>
            <Text style={[styles.startSub, { color: c.primaryForeground }]}>{settings.mode === 'run' ? 'the run' : 'the walk'}</Text>
          </LinearGradient>
        </Pressable>
      </View>

      <Card style={{ marginTop: 8 }}>
        <Eyebrow>Out there with you</Eyebrow>
        <View style={styles.chipRow}>
          {(Object.keys(personalityMeta) as Personality[]).map((p) => (
            <Chip
              key={p}
              testID={`home-personality-${p}`}
              label={personalityMeta[p].name}
              icon={personalityMeta[p].icon}
              active={settings.personality === p}
              onPress={() => updateSettings({ personality: p })}
            />
          ))}
        </View>
        <Text style={[styles.persLine, { color: c.mutedForeground }]}>{personalityMeta[settings.personality].line}</Text>
        <View style={[styles.divider, { backgroundColor: c.border }]} />
        <ToggleRow
          testID="home-voice-toggle"
          title="Spoken voice"
          detail="Hear replies out loud"
          value={settings.voiceEnabled}
          onChange={(v) => updateSettings({ voiceEnabled: v })}
        />
        <ToggleRow
          testID="home-coaching-toggle"
          title="Check-ins"
          detail={`A short word every ${settings.cadenceMinutes} min`}
          value={settings.coachingEnabled}
          onChange={(v) => updateSettings({ coachingEnabled: v })}
        />
      </Card>

      <View style={{ gap: 10, marginTop: 20, paddingHorizontal: 4 }}>
        <Notice icon="map-pin">GPS tracks only while Stride is open on screen. Lock the phone and distance pauses.</Notice>
        <Notice icon="mic">Tap to talk. The mic is never always listening.</Notice>
        <Notice icon="wifi">Replies are an AI voice (ElevenLabs) and need an internet connection.</Notice>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  hero: { fontFamily: 'Inter_700Bold', fontSize: 38, letterSpacing: -1.4, lineHeight: 42, marginTop: 8 },
  sub: { fontFamily: 'Inter_400Regular', fontSize: 16, lineHeight: 23, marginTop: 10, maxWidth: 320 },
  modeRow: { flexDirection: 'row', gap: 12, marginTop: 28 },
  modeCard: { flex: 1, borderRadius: 22, borderWidth: 1, padding: 16, gap: 6 },
  modeLabel: { fontFamily: 'Inter_700Bold', fontSize: 22, letterSpacing: -0.6, marginTop: 8 },
  modeSub: { fontFamily: 'Inter_500Medium', fontSize: 13 },
  startWrap: { alignItems: 'center', justifyContent: 'center', height: 240, marginVertical: 12 },
  startRing: { position: 'absolute', width: 210, height: 210, borderRadius: 105, borderWidth: 2 },
  startBtn: { width: 168, height: 168, borderRadius: 84, alignItems: 'center', justifyContent: 'center' },
  startText: { fontFamily: 'Inter_700Bold', fontSize: 32, letterSpacing: -1 },
  startSub: { fontFamily: 'Inter_500Medium', fontSize: 14, opacity: 0.85 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  persLine: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 10 },
  divider: { height: 1, marginVertical: 10 },
});
