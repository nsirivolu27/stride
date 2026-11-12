import React from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import { useColors } from '@/hooks/useColors';
import { personalityMeta, useStride, type Personality } from '@/context/StrideContext';
import { Card, Chip, Eyebrow, Notice, ToggleRow, tap } from '@/components/ui';

const CADENCES = [2, 3, 4, 6, 10];

export default function CompanionScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings, updateSettings } = useStride();
  const topPad = Platform.OS === 'web' ? 67 : insets.top;

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: c.background }}
      contentContainerStyle={{ paddingTop: topPad + 16, paddingBottom: insets.bottom + 120, paddingHorizontal: 20, gap: 16 }}
    >
      <View>
        <Eyebrow>Companion</Eyebrow>
        <Text style={[styles.title, { color: c.foreground }]}>Who runs beside you</Text>
      </View>

      <View style={{ gap: 10 }}>
        {(Object.keys(personalityMeta) as Personality[]).map((p) => {
          const m = personalityMeta[p];
          const active = settings.personality === p;
          return (
            <Pressable
              key={p}
              testID={`personality-${p}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => {
                tap();
                updateSettings({ personality: p });
              }}
              style={({ pressed }) => [
                styles.pers,
                {
                  backgroundColor: active ? c.night : c.card,
                  borderColor: active ? c.night : c.border,
                  transform: [{ scale: pressed ? 0.98 : 1 }],
                },
              ]}
            >
              <View style={[styles.persIcon, { backgroundColor: active ? c.primary : c.muted }]}>
                <Feather name={m.icon} size={20} color={active ? c.primaryForeground : c.foreground} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={[styles.persName, { color: active ? c.nightText : c.foreground }]}>{m.name}</Text>
                <Text style={[styles.persLine, { color: active ? c.nightMuted : c.mutedForeground }]}>{m.line}</Text>
              </View>
              <Feather name={active ? 'check-circle' : 'circle'} size={20} color={active ? c.accent : c.border} />
            </Pressable>
          );
        })}
      </View>

      <Card>
        <Eyebrow>Voice</Eyebrow>
        <ToggleRow
          testID="voice-toggle"
          title="Speak replies"
          detail="Off means replies arrive as text only and check-ins stop."
          value={settings.voiceEnabled}
          onChange={(v) => updateSettings({ voiceEnabled: v })}
        />
        <ToggleRow
          testID="greet-toggle"
          title="Say hello at the start"
          value={settings.greetOnStart}
          onChange={(v) => updateSettings({ greetOnStart: v })}
        />
      </Card>

      <Card>
        <Eyebrow>Coaching check-ins</Eyebrow>
        <ToggleRow
          testID="coaching-toggle"
          title="Automatic check-ins"
          detail="A short spoken note on pace, effort or breath. Never while paused."
          value={settings.coachingEnabled}
          onChange={(v) => updateSettings({ coachingEnabled: v })}
        />
        <Text style={[styles.label, { color: c.mutedForeground, opacity: settings.coachingEnabled ? 1 : 0.5 }]}>Every</Text>
        <View style={styles.row} pointerEvents={settings.coachingEnabled ? 'auto' : 'none'}>
          {CADENCES.map((m) => (
            <Chip
              key={m}
              testID={`cadence-${m}`}
              label={`${m} min`}
              active={settings.cadenceMinutes === m}
              onPress={() => updateSettings({ cadenceMinutes: m })}
            />
          ))}
        </View>
      </Card>

      <Card>
        <Eyebrow>Units</Eyebrow>
        <View style={[styles.row, { marginTop: 10 }]}>
          <Chip testID="units-km" label="Kilometers" active={settings.units === 'km'} onPress={() => updateSettings({ units: 'km' })} />
          <Chip testID="units-mi" label="Miles" active={settings.units === 'mi'} onPress={() => updateSettings({ units: 'mi' })} />
        </View>
      </Card>

      <View style={{ gap: 10, paddingHorizontal: 4 }}>
        <Notice icon="cpu">The voice is AI-generated speech from ElevenLabs. It is not a real person, and it needs internet.</Notice>
        <Notice icon="shield">When you talk, your recording is sent to ElevenLabs for transcription. Conversation text is sent to an AI service to compose a reply, then ElevenLabs speaks it. Summaries and transcripts are saved on this device.</Notice>
        <Notice icon="mic">The mic only records after you tap talk, and stops when you tap again. It never listens in the background.</Notice>
        <Notice icon="map-pin">Distance uses GPS only while the app is open on screen. Sessions stay on this phone.</Notice>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: 'Inter_700Bold', fontSize: 32, letterSpacing: -1.1, marginTop: 6 },
  pers: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 20, borderWidth: 1 },
  persIcon: { width: 44, height: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  persName: { fontFamily: 'Inter_700Bold', fontSize: 17 },
  persLine: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2 },
  label: { fontFamily: 'Inter_600SemiBold', fontSize: 13, marginTop: 8, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
