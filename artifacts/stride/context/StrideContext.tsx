import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Units } from '@/lib/format';

export type Mode = 'run' | 'walk';
export type Personality = 'friend' | 'coach' | 'mindful';

export interface Settings {
  mode: Mode;
  personality: Personality;
  voiceEnabled: boolean;
  coachingEnabled: boolean;
  cadenceMinutes: number;
  greetOnStart: boolean;
  units: Units;
}

export interface SessionLine {
  role: 'user' | 'assistant';
  content: string;
}

export interface SavedSession {
  id: string;
  mode: Mode;
  personality: Personality;
  startedAt: string;
  endedAt: string;
  elapsedSeconds: number;
  distanceMeters: number | null;
  gpsStatus: 'tracked' | 'denied' | 'unavailable';
  conversation: SessionLine[];
}

const SETTINGS_KEY = 'stride.settings.v1';
const HISTORY_KEY = 'stride.history.v1';

export const defaultSettings: Settings = {
  mode: 'run',
  personality: 'friend',
  voiceEnabled: true,
  coachingEnabled: true,
  cadenceMinutes: 4,
  greetOnStart: true,
  units: 'km',
};

interface Ctx {
  ready: boolean;
  settings: Settings;
  updateSettings: (patch: Partial<Settings>) => void;
  history: SavedSession[];
  saveSession: (s: SavedSession) => Promise<void>;
  deleteSession: (id: string) => Promise<void>;
}

const StrideContext = createContext<Ctx | null>(null);

export function StrideProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [history, setHistory] = useState<SavedSession[]>([]);
  const historyRef = useRef<SavedSession[]>([]);
  const storageLoadedRef = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const [s, h] = await Promise.all([
          AsyncStorage.getItem(SETTINGS_KEY),
          AsyncStorage.getItem(HISTORY_KEY),
        ]);
        if (s) setSettings({ ...defaultSettings, ...JSON.parse(s) });
        if (h) {
          const saved = JSON.parse(h);
          if (!Array.isArray(saved)) throw new Error('Invalid history');
          historyRef.current = saved;
          setHistory(saved);
        }
        storageLoadedRef.current = true;
      } catch {
        Alert.alert('Storage unavailable', 'Your saved data could not be loaded. Try reopening the app before saving new sessions.');
      } finally {
        setReady(true);
      }
    })();
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {
        Alert.alert('Settings not saved', 'Your changes apply for now, but could not be saved on this device.');
      });
      return next;
    });
  }, []);

  const saveSession = useCallback(async (s: SavedSession) => {
    if (!storageLoadedRef.current) throw new Error('Saved history could not be loaded safely');
    const next = [s, ...historyRef.current.filter((p) => p.id !== s.id)];
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    historyRef.current = next;
    setHistory(next);
  }, []);

  const deleteSession = useCallback(async (id: string) => {
    if (!storageLoadedRef.current) throw new Error('Saved history could not be loaded safely');
    const next = historyRef.current.filter((p) => p.id !== id);
    await AsyncStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    historyRef.current = next;
    setHistory(next);
  }, []);

  const value = useMemo(
    () => ({ ready, settings, updateSettings, history, saveSession, deleteSession }),
    [ready, settings, updateSettings, history, saveSession, deleteSession],
  );

  return <StrideContext.Provider value={value}>{children}</StrideContext.Provider>;
}

export function useStride() {
  const ctx = useContext(StrideContext);
  if (!ctx) throw new Error('useStride must be used inside StrideProvider');
  return ctx;
}

export const personalityMeta: Record<Personality, { name: string; line: string; icon: 'smile' | 'trending-up' | 'wind' }> = {
  friend: { name: 'Friend', line: 'Chatty, warm, laughs at your jokes.', icon: 'smile' },
  coach: { name: 'Coach', line: 'Pace, form, effort. Kind but direct.', icon: 'trending-up' },
  mindful: { name: 'Mindful', line: 'Breath, body, and the street around you.', icon: 'wind' },
};
