import React from 'react';
import { Platform, Pressable, StyleSheet, Switch, Text, View, type ViewStyle } from 'react-native';
import { Feather } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';

export function tap() {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
}

export function Eyebrow({ children, color }: { children: React.ReactNode; color?: string }) {
  const c = useColors();
  return <Text style={[styles.eyebrow, { color: color ?? c.mutedForeground }]}>{children}</Text>;
}

export function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle | ViewStyle[] }) {
  const c = useColors();
  return (
    <View style={[{ backgroundColor: c.card, borderColor: c.border, borderRadius: c.radius, borderWidth: 1, padding: 18 }, style]}>
      {children}
    </View>
  );
}

export function Chip({
  label,
  active,
  onPress,
  testID,
  icon,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  testID?: string;
  icon?: keyof typeof Feather.glyphMap;
}) {
  const c = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [
        styles.chip,
        {
          backgroundColor: active ? c.foreground : 'transparent',
          borderColor: active ? c.foreground : c.border,
          transform: [{ scale: pressed ? 0.96 : 1 }],
        },
      ]}
    >
      {icon ? <Feather name={icon} size={14} color={active ? c.background : c.foreground} /> : null}
      <Text style={[styles.chipText, { color: active ? c.background : c.foreground }]}>{label}</Text>
    </Pressable>
  );
}

export function ToggleRow({
  title,
  detail,
  value,
  onChange,
  testID,
}: {
  title: string;
  detail?: string;
  value: boolean;
  onChange: (v: boolean) => void;
  testID?: string;
}) {
  const c = useColors();
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={[styles.toggleTitle, { color: c.foreground }]}>{title}</Text>
        {detail ? <Text style={[styles.toggleDetail, { color: c.mutedForeground }]}>{detail}</Text> : null}
      </View>
      <Switch
        testID={testID}
        accessibilityLabel={title}
        value={value}
        onValueChange={(v) => {
          tap();
          onChange(v);
        }}
        trackColor={{ true: c.primary, false: c.muted }}
        thumbColor={c.card}
      />
    </View>
  );
}

export function Notice({ icon, children }: { icon: keyof typeof Feather.glyphMap; children: React.ReactNode }) {
  const c = useColors();
  return (
    <View style={styles.notice}>
      <Feather name={icon} size={14} color={c.mutedForeground} style={{ marginTop: 2 }} />
      <Text style={[styles.noticeText, { color: c.mutedForeground }]}>{children}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontFamily: 'Inter_600SemiBold', fontSize: 11, letterSpacing: 1.6, textTransform: 'uppercase' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipText: { fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  toggleTitle: { fontFamily: 'Inter_600SemiBold', fontSize: 15 },
  toggleDetail: { fontFamily: 'Inter_400Regular', fontSize: 13, marginTop: 2, lineHeight: 18 },
  notice: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  noticeText: { flex: 1, fontFamily: 'Inter_400Regular', fontSize: 12.5, lineHeight: 18 },
});
