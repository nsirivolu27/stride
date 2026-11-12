/**
 * Provider-agnostic audio helpers. The backend decides which voice provider
 * generates speech; the client only records audio and plays back WAV/base64.
 */
import { Platform } from 'react-native';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

export type RecordingFormat = 'wav' | 'mp3' | 'm4a' | 'webm';

export async function uriToBase64(uri: string): Promise<{ base64: string; format: RecordingFormat }> {
  if (Platform.OS === 'web') {
    const res = await fetch(uri);
    const blob = await res.blob();
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const out = String(reader.result ?? '');
        resolve(out.slice(out.indexOf(',') + 1));
      };
      reader.onerror = () => reject(new Error('Could not read recording'));
      reader.readAsDataURL(blob);
    });
    const t = blob.type || '';
    const format: RecordingFormat = t.includes('mp4') || t.includes('m4a') ? 'm4a' : t.includes('wav') ? 'wav' : 'webm';
    return { base64, format };
  }
  const file = new File(uri);
  const base64 = await file.base64();
  const lower = uri.toLowerCase();
  const format: RecordingFormat = lower.endsWith('.wav') ? 'wav' : lower.endsWith('.mp3') ? 'mp3' : 'm4a';
  return { base64, format };
}

export interface PlaybackHandle {
  stop: () => void;
  done: Promise<void>;
}

/** Plays base64 audio. Resolves `done` when finished or stopped. */
export function playBase64(base64: string, mimeType: string): PlaybackHandle {
  const mime = mimeType || 'audio/wav';
  if (Platform.OS === 'web') {
    const AudioCtor = (globalThis as unknown as { Audio?: new (src: string) => HTMLAudioElement }).Audio;
    if (!AudioCtor) throw new Error('Audio playback is unavailable in this browser.');
    const el = new AudioCtor(`data:${mime};base64,${base64}`);
    let resolveFn: () => void = () => {};
    let rejectFn: (error: Error) => void = () => {};
    const done = new Promise<void>((r, reject) => { resolveFn = r; rejectFn = reject; });
    el.onended = () => resolveFn();
    el.onerror = () => rejectFn(new Error('Could not play the voice reply. Please try again.'));
    el.play().catch(() => rejectFn(new Error('Voice playback was blocked. Tap Talk to enable audio.')));
    return {
      stop: () => {
        el.pause();
        resolveFn();
      },
      done,
    };
  }

  let player: AudioPlayer | null = null;
  let finished = false;
  let resolveFn: () => void = () => {};
  let rejectFn: (error: Error) => void = () => {};
  const done = new Promise<void>((r, reject) => { resolveFn = r; rejectFn = reject; });
  let cachedFile: File | null = null;
  const finish = () => {
    if (finished) return;
    finished = true;
    try {
      player?.remove();
      cachedFile?.delete();
    } catch {}
    resolveFn();
  };
  (async () => {
    try {
      const ext = mime.includes('mpeg') || mime.includes('mp3') ? 'mp3' : 'wav';
      const file = new File(Paths.cache, `stride-reply-${Date.now()}.${ext}`);
      cachedFile = file;
      await file.write(base64, { encoding: 'base64' });
      if (finished) return;
      player = createAudioPlayer({ uri: file.uri });
      player.addListener('playbackStatusUpdate', (st) => {
        if (st.didJustFinish) finish();
      });
      player.play();
    } catch {
      rejectFn(new Error('Could not play the voice reply. Please try again.'));
      finish();
    }
  })();
  return {
    stop: () => {
      try {
        player?.pause();
      } catch {}
      finish();
    },
    done,
  };
}
