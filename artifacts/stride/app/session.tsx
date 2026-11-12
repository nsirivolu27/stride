import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Feather } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { useKeepAwake } from 'expo-keep-awake';
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import Animated, {
  Easing,
  FadeInDown,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withTiming,
  cancelAnimation,
} from 'react-native-reanimated';
import { companionVoice, type CompanionVoiceRequest } from '@workspace/api-client-react';
import { useColors } from '@/hooks/useColors';
import { personalityMeta, useStride, type SessionLine } from '@/context/StrideContext';
import { formatClock, formatDistance, formatPace, haversine, makeId } from '@/lib/format';
import { playBase64, uriToBase64, type PlaybackHandle } from '@/lib/voice';
import { tap } from '@/components/ui';

type GpsState = 'requesting' | 'tracking' | 'denied' | 'unavailable';
type VoiceState = 'idle' | 'recording' | 'thinking' | 'speaking';

interface PendingRequest {
  audio?: string;
  format?: CompanionVoiceRequest['format'];
  prompt?: string;
  userLine?: string;
}

const MAX_ACCURACY_M = 35;

function KeepAwake() {
  useKeepAwake();
  return null;
}

export default function SessionScreen() {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const { settings, saveSession } = useStride();
  const { mode, personality, units } = settings;
  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const bottomPad = Platform.OS === 'web' ? 34 : insets.bottom;

  // ---- Clock -----------------------------------------------------------
  const startedAtRef = useRef(new Date().toISOString());
  const activeMsRef = useRef(0);
  const segmentStartRef = useRef<number | null>(Date.now());
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const finishedRef = useRef(false);

  const currentElapsed = useCallback(() => {
    const seg = segmentStartRef.current ? Date.now() - segmentStartRef.current : 0;
    return Math.floor((activeMsRef.current + seg) / 1000);
  }, []);

  // ---- GPS ---------------------------------------------------------------
  const [gps, setGps] = useState<GpsState>('requesting');
  const [distance, setDistance] = useState(0);
  const distanceRef = useRef(0);
  const lastPointRef = useRef<{ latitude: number; longitude: number } | null>(null);
  const [accuracy, setAccuracy] = useState<number | null>(null);

  useEffect(() => {
    let sub: Location.LocationSubscription | null = null;
    let cancelled = false;
    (async () => {
      try {
        const perm = await Location.requestForegroundPermissionsAsync();
        if (cancelled) return;
        if (perm.status !== 'granted') {
          setGps('denied');
          return;
        }
        const s = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 3 },
          (loc) => {
            const acc = loc.coords.accuracy ?? 999;
            setAccuracy(acc);
            if (pausedRef.current || finishedRef.current) return;
            if (acc > MAX_ACCURACY_M) return;
            const pt = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
            const last = lastPointRef.current;
            if (last) {
              const d = haversine(last, pt);
              // ignore sub-noise jitter and impossible jumps
              if (d < 2) return;
              if (d > 120) {
                lastPointRef.current = pt;
                return;
              }
              distanceRef.current += d;
              setDistance(distanceRef.current);
            }
            lastPointRef.current = pt;
          },
        );
        if (cancelled) s.remove();
        else {
          sub = s;
          setGps('tracking');
        }
      } catch {
        if (!cancelled) setGps('unavailable');
      }
    })();
    return () => {
      cancelled = true;
      sub?.remove();
    };
  }, []);

  const distanceKnown = gps === 'tracking';

  // ---- Voice -------------------------------------------------------------
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [voice, setVoice] = useState<VoiceState>('idle');
  const busyRef = useRef(false);
  const playbackRef = useRef<PlaybackHandle | null>(null);
  const [lines, setLines] = useState<SessionLine[]>([]);
  const linesRef = useRef<SessionLine[]>([]);
  const [error, setError] = useState<string | null>(null);
  const lastRequestRef = useRef<PendingRequest | null>(null);
  const [micDenied, setMicDenied] = useState(false);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  const voiceOnRef = useRef(settings.voiceEnabled);
  voiceOnRef.current = settings.voiceEnabled;
  const [muted, setMuted] = useState(!settings.voiceEnabled);
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);

  const pushLine = useCallback((l: SessionLine) => {
    linesRef.current = [...linesRef.current, l];
    setLines(linesRef.current);
  }, []);

  const stopPlayback = useCallback(() => {
    playbackRef.current?.stop();
    playbackRef.current = null;
  }, []);

  const send = useCallback(
    async (req: PendingRequest) => {
      if (busyRef.current || finishedRef.current) return;
      busyRef.current = true;
      lastRequestRef.current = req;
      setError(null);
      setVoice('thinking');
      const history = linesRef.current.slice(-12);
      if (req.userLine) pushLine({ role: 'user', content: req.userLine });
      try {
        const reply = await companionVoice({
          audio: req.audio,
          format: req.format,
          prompt: req.prompt,
          mode,
          personality,
          elapsedSeconds: currentElapsed(),
          distanceMeters: distanceKnown ? Math.round(distanceRef.current) : 0,
          history,
        });
        if (finishedRef.current) return;
        lastRequestRef.current = null;
        if (reply.userTranscript && req.audio) {
          linesRef.current = linesRef.current.map((line, index, all) =>
            index === all.length - 1 && line.role === 'user'
              ? { ...line, content: reply.userTranscript! }
              : line,
          );
          setLines(linesRef.current);
        }
        if (reply.transcript) pushLine({ role: 'assistant', content: reply.transcript });
        if (!mutedRef.current && !pausedRef.current && reply.audio) {
          setVoice('speaking');
          const h = playBase64(reply.audio, reply.mimeType);
          playbackRef.current = h;
          await h.done;
          if (playbackRef.current === h) playbackRef.current = null;
        }
      } catch (e) {
        if (req.userLine) {
          // roll back the optimistic user line so retry doesn't duplicate it
          linesRef.current = linesRef.current.slice(0, -1);
          setLines(linesRef.current);
        }
        const msg = e instanceof Error ? e.message : 'Request failed';
        setError(/network|fetch/i.test(msg) ? 'No connection. Your companion needs internet.' : msg.replace(/^HTTP \d+[^:]*:\s*/, '').slice(0, 230));
      } finally {
        busyRef.current = false;
        if (!finishedRef.current) setVoice('idle');
      }
    },
    [mode, personality, currentElapsed, distanceKnown, pushLine],
  );
  const sendRef = useRef(send);
  sendRef.current = send;

  // greeting — once
  const greetedRef = useRef(false);
  useEffect(() => {
    if (greetedRef.current) return;
    greetedRef.current = true;
    if (settings.greetOnStart && settings.voiceEnabled) {
      sendRef.current({
        prompt: `Greet me warmly in one or two short sentences as I start my ${mode}. Keep it brief.`,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- tick + auto-coaching ---------------------------------------------
  const nextCoachRef = useRef(settings.cadenceMinutes * 60);
  useEffect(() => {
    const t = setInterval(() => {
      const e = currentElapsed();
      setElapsed(e);
      if (
        settings.coachingEnabled &&
        !mutedRef.current &&
        !pausedRef.current &&
        !busyRef.current &&
        !finishedRef.current &&
        e >= nextCoachRef.current
      ) {
        nextCoachRef.current = e + settings.cadenceMinutes * 60;
        sendRef.current({
          prompt: `Give me a brief spoken check-in (max two sentences) with practical, gentle ${mode === 'run' ? 'running' : 'walking'} coaching based on my time${distanceRef.current > 0 ? ' and distance' : ''}.`,
        });
      }
    }, 1000);
    return () => clearInterval(t);
  }, [currentElapsed, settings.coachingEnabled, settings.cadenceMinutes, mode]);

  useEffect(() => {
    scrollRef.current?.scrollToEnd({ animated: true });
  }, [lines.length]);

  // cleanup on unmount
  useEffect(() => {
    return () => {
      finishedRef.current = true;
      playbackRef.current?.stop();
      try {
        if (recorder.isRecording) recorder.stop();
      } catch {}
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Controls ----------------------------------------------------------
  const togglePause = () => {
    tap();
    if (pausedRef.current) {
      segmentStartRef.current = Date.now();
      lastPointRef.current = null; // don't bridge the gap
      pausedRef.current = false;
      setPaused(false);
      // don't fire coaching immediately on resume
      nextCoachRef.current = Math.max(nextCoachRef.current, currentElapsed() + 60);
    } else {
      stopPlayback();
      if (segmentStartRef.current) activeMsRef.current += Date.now() - segmentStartRef.current;
      segmentStartRef.current = null;
      pausedRef.current = true;
      setPaused(true);
      setElapsed(currentElapsed());
    }
  };

  const toggleMute = () => {
    tap();
    const next = !mutedRef.current;
    mutedRef.current = next;
    setMuted(next);
    if (next) stopPlayback();
  };

  const startRecording = async () => {
    if (busyRef.current) {
      if (voice === 'speaking') stopPlayback();
      else return;
    }
    busyRef.current = true;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) {
        busyRef.current = false;
        setMicDenied(true);
        setTyping(true);
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setVoice('recording');
    } catch {
      busyRef.current = false;
      setMicDenied(true);
      setTyping(true);
      setError('Microphone unavailable here. You can type instead.');
    }
  };

  const stopRecordingAndSend = async () => {
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      const uri = recorder.uri;
      setVoice('idle');
      if (!uri) throw new Error('no recording');
      const { base64, format } = await uriToBase64(uri);
      busyRef.current = false;
      await send({ audio: base64, format, userLine: '(spoken message)' });
    } catch {
      busyRef.current = false;
      setVoice('idle');
      setError('Could not capture that. Try again.');
    }
  };

  const onTalk = () => {
    tap();
    if (voice === 'recording') stopRecordingAndSend();
    else startRecording();
  };

  const sendTyped = () => {
    const text = draft.trim();
    if (!text || busyRef.current) return;
    setDraft('');
    send({ prompt: text, userLine: text });
  };

  const retry = () => {
    const r = lastRequestRef.current;
    if (r) send(r);
  };

  const doFinish = async () => {
    if (finishedRef.current) return;
    const total = currentElapsed();
    finishedRef.current = true;
    stopPlayback();
    try {
      if (recorder.isRecording) await recorder.stop();
    } catch {}
    const id = makeId();
    if (total > 0) {
      try {
        await saveSession({
        id,
        mode,
        personality,
        startedAt: startedAtRef.current,
        endedAt: new Date().toISOString(),
        elapsedSeconds: total,
        distanceMeters: distanceKnown ? Math.round(distanceRef.current) : null,
        gpsStatus: gps === 'tracking' ? 'tracked' : gps === 'denied' ? 'denied' : 'unavailable',
        conversation: linesRef.current,
        });
        router.replace({ pathname: '/history/[id]', params: { id } });
      } catch {
        finishedRef.current = false;
        setError('Your session could not be saved. Please tap Finish to try again.');
      }
    } else {
      router.back();
    }
  };

  const confirmFinish = () => {
    tap();
    if (Platform.OS === 'web') {
      if ((globalThis as unknown as { confirm: (m: string) => boolean }).confirm('Finish and save this session?')) doFinish();
      return;
    }
    Alert.alert('Finish session?', 'We will save the summary to your history.', [
      { text: 'Keep going', style: 'cancel' },
      { text: 'Finish', onPress: doFinish },
    ]);
  };

  const discard = () => {
    const go = () => {
      finishedRef.current = true;
      stopPlayback();
      router.back();
    };
    if (Platform.OS === 'web') {
      if ((globalThis as unknown as { confirm: (m: string) => boolean }).confirm('Leave without saving?')) go();
      return;
    }
    Alert.alert('Leave without saving?', 'Nothing from this session will be kept.', [
      { text: 'Stay', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: go },
    ]);
  };

  // ---- Motion ------------------------------------------------------------
  const pulse = useSharedValue(0);
  useEffect(() => {
    if (voice === 'recording' || voice === 'speaking' || voice === 'thinking') {
      pulse.value = 0;
      pulse.value = withRepeat(
        withTiming(1, { duration: voice === 'recording' ? 900 : 1600, easing: Easing.out(Easing.quad) }),
        -1,
        false,
      );
    } else {
      cancelAnimation(pulse);
      pulse.value = withTiming(0, { duration: 200 });
    }
  }, [voice, pulse]);
  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: 1 + pulse.value * 0.6 }],
    opacity: (1 - pulse.value) * 0.5,
  }));

  const voiceLabel =
    voice === 'recording' ? 'Listening. Tap to send.' : voice === 'thinking' ? 'Thinking...' : voice === 'speaking' ? 'Speaking. Tap to interrupt.' : 'Tap to talk';

  const gpsNote =
    gps === 'requesting'
      ? 'Finding GPS...'
      : gps === 'denied'
        ? 'Location off. Timing only, distance unavailable.'
        : gps === 'unavailable'
          ? 'GPS unavailable. Timing only.'
          : paused
            ? 'Paused. Distance on hold.'
            : accuracy != null && accuracy > MAX_ACCURACY_M
              ? `Weak signal (±${Math.round(accuracy)} m)`
              : 'GPS live · foreground only';

  return (
    <View style={{ flex: 1, backgroundColor: c.night }}>
      <KeepAwake />
      <View style={{ paddingTop: topPad + 8, paddingHorizontal: 20 }}>
        <View style={styles.topBar}>
          <Pressable testID="session-discard" accessibilityLabel="Leave without saving" onPress={discard} hitSlop={12}>
            <Feather name="x" size={24} color={c.nightMuted} />
          </Pressable>
          <View style={[styles.pill, { backgroundColor: c.nightRaised }]}>
            <View style={[styles.dot, { backgroundColor: paused ? c.accent : gps === 'tracking' ? c.success : c.nightMuted }]} />
            <Text style={[styles.pillText, { color: c.nightText }]}>
              {mode === 'run' ? 'Run' : 'Walk'} · {personalityMeta[personality].name}
            </Text>
          </View>
          <Pressable
            testID="session-mute"
            accessibilityLabel={muted ? 'Unmute companion' : 'Mute companion'}
            onPress={toggleMute}
            hitSlop={12}
          >
            <Feather name={muted ? 'volume-x' : 'volume-2'} size={22} color={muted ? c.primary : c.nightMuted} />
          </Pressable>
        </View>

        <Text testID="session-elapsed" style={[styles.clock, { color: paused ? c.nightMuted : c.nightText }]}>
          {formatClock(elapsed)}
        </Text>
        <View style={styles.metrics}>
          <View style={{ flex: 1 }}>
            <Text testID="session-distance" style={[styles.metricVal, { color: c.accent }]}>
              {distanceKnown ? formatDistance(distance, units) : '--'}
            </Text>
            <Text style={[styles.metricLbl, { color: c.nightMuted }]}>{units}</Text>
          </View>
          <View style={{ flex: 1 }}>
            <Text style={[styles.metricVal, { color: c.nightText }]}>
              {formatPace(distanceKnown ? distance : null, elapsed, units)}
            </Text>
            <Text style={[styles.metricLbl, { color: c.nightMuted }]}>avg min/{units}</Text>
          </View>
        </View>
        <View style={styles.gpsRow}>
          <Feather name="map-pin" size={12} color={c.nightMuted} />
          <Text style={[styles.gpsText, { color: c.nightMuted }]}>{gpsNote}</Text>
          {gps === 'denied' && Platform.OS !== 'web' ? (
            <Pressable testID="open-settings" onPress={() => Linking.openSettings()}>
              <Text style={[styles.gpsLink, { color: c.accent }]}>Settings</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      <ScrollView
        ref={scrollRef}
        style={[styles.convo, { borderColor: c.nightLine }]}
        contentContainerStyle={{ padding: 16, gap: 10, flexGrow: 1 }}
      >
        {lines.length === 0 ? (
          <View style={styles.convoEmpty}>
            <Text style={[styles.convoEmptyText, { color: c.nightMuted }]}>
              {muted
                ? 'Companion muted. Check-ins are off until you unmute.'
                : 'Tap the button and say anything. How the legs feel, what you passed, what is on your mind.'}
            </Text>
          </View>
        ) : (
          lines.map((l, i) => (
            <Animated.View
              key={i}
              entering={FadeInDown.duration(320)}
              style={[
                styles.line,
                l.role === 'assistant'
                  ? { alignSelf: 'flex-start', backgroundColor: c.nightRaised }
                  : { alignSelf: 'flex-end', backgroundColor: c.primary },
              ]}
            >
              <Text style={[styles.lineText, { color: l.role === 'assistant' ? c.nightText : c.primaryForeground }]}>{l.content}</Text>
            </Animated.View>
          ))
        )}
        {error ? (
          <View style={[styles.error, { borderColor: c.primary }]}>
            <Text style={[styles.errorText, { color: c.nightText }]}>{error}</Text>
            {lastRequestRef.current ? (
              <Pressable testID="voice-retry" onPress={retry} style={[styles.retry, { backgroundColor: c.primary }]}>
                <Text style={[styles.retryText, { color: c.primaryForeground }]}>Retry</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </ScrollView>

      <View style={{ paddingHorizontal: 20, paddingBottom: bottomPad + 12, gap: 14 }}>
        {typing ? (
          <View style={[styles.inputRow, { backgroundColor: c.nightRaised }]}>
            <TextInput
              testID="typed-input"
              value={draft}
              onChangeText={setDraft}
              placeholder={micDenied ? 'Mic off. Type to your companion' : 'Type to your companion'}
              placeholderTextColor={c.nightMuted}
              style={[styles.input, { color: c.nightText }]}
              onSubmitEditing={sendTyped}
              returnKeyType="send"
            />
            <Pressable testID="typed-send" onPress={sendTyped} hitSlop={8} disabled={voice !== 'idle'}>
              <Feather name="send" size={20} color={voice === 'idle' ? c.accent : c.nightMuted} />
            </Pressable>
          </View>
        ) : null}

        <View style={styles.controls}>
          <Pressable
            testID="session-pause"
            accessibilityLabel={paused ? 'Resume' : 'Pause'}
            onPress={togglePause}
            style={({ pressed }) => [styles.side, { backgroundColor: c.nightRaised, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
          >
            <Feather name={paused ? 'play' : 'pause'} size={22} color={c.nightText} />
          </Pressable>

          <View style={styles.talkWrap}>
            <Animated.View style={[styles.talkPulse, { backgroundColor: voice === 'recording' ? c.primary : c.accent }, pulseStyle]} />
            <Pressable
              testID="session-talk"
              accessibilityLabel={voiceLabel}
              onPress={onTalk}
              disabled={voice === 'thinking'}
              style={({ pressed }) => [
                styles.talk,
                {
                  backgroundColor: voice === 'recording' ? c.primary : c.accent,
                  transform: [{ scale: pressed ? 0.93 : 1 }],
                  opacity: voice === 'thinking' ? 0.7 : 1,
                },
              ]}
            >
              <Feather
                name={voice === 'recording' ? 'square' : voice === 'speaking' ? 'volume-2' : voice === 'thinking' ? 'more-horizontal' : 'mic'}
                size={30}
                color={voice === 'recording' ? c.primaryForeground : c.accentForeground}
              />
            </Pressable>
          </View>

          <Pressable
            testID="session-finish"
            accessibilityLabel="Finish session"
            onPress={confirmFinish}
            style={({ pressed }) => [styles.side, { backgroundColor: c.primary, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
          >
            <Feather name="flag" size={20} color={c.primaryForeground} />
          </Pressable>
        </View>
        <View style={styles.footRow}>
          <Text style={[styles.voiceLabel, { color: c.nightMuted }]}>{voiceLabel}</Text>
          <Pressable testID="toggle-typing" onPress={() => setTyping((t) => !t)} hitSlop={8}>
            <Feather name="type" size={16} color={typing ? c.accent : c.nightMuted} />
          </Pressable>
        </View>
        <Text style={[styles.disclose, { color: c.nightMuted }]}>
          AI voice by ElevenLabs · needs internet · mic records only after you tap
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  pillText: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  clock: { fontFamily: 'Inter_700Bold', fontSize: 76, letterSpacing: -3, marginTop: 16, fontVariant: ['tabular-nums'] },
  metrics: { flexDirection: 'row', marginTop: 4 },
  metricVal: { fontFamily: 'Inter_700Bold', fontSize: 32, letterSpacing: -1, fontVariant: ['tabular-nums'] },
  metricLbl: { fontFamily: 'Inter_500Medium', fontSize: 12, marginTop: 2 },
  gpsRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12 },
  gpsText: { fontFamily: 'Inter_500Medium', fontSize: 12, flexShrink: 1 },
  gpsLink: { fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  convo: { flex: 1, marginHorizontal: 20, marginVertical: 16, borderTopWidth: 1, borderBottomWidth: 1 },
  convoEmpty: { flex: 1, justifyContent: 'center' },
  convoEmptyText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 22, textAlign: 'center', paddingHorizontal: 12 },
  line: { maxWidth: '88%', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 18 },
  lineText: { fontFamily: 'Inter_400Regular', fontSize: 15, lineHeight: 21 },
  error: { borderWidth: 1, borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  errorText: { flex: 1, fontFamily: 'Inter_500Medium', fontSize: 13 },
  retry: { paddingHorizontal: 14, paddingVertical: 7, borderRadius: 999 },
  retryText: { fontFamily: 'Inter_700Bold', fontSize: 13 },
  inputRow: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, paddingHorizontal: 16, gap: 10 },
  input: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 15, paddingVertical: 12 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12 },
  side: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  talkWrap: { width: 110, height: 110, alignItems: 'center', justifyContent: 'center' },
  talkPulse: { position: 'absolute', width: 96, height: 96, borderRadius: 48 },
  talk: { width: 96, height: 96, borderRadius: 48, alignItems: 'center', justifyContent: 'center' },
  footRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 12 },
  voiceLabel: { fontFamily: 'Inter_600SemiBold', fontSize: 13 },
  disclose: { fontFamily: 'Inter_400Regular', fontSize: 11, textAlign: 'center' },
});
