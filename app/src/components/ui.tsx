import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import type { ReqStatus } from '../lib/types';
import { colors, fonts, radius, space } from '../theme';

export function Screen({ children, title, right, refreshing, onRefresh, scroll = true }: {
  children: ReactNode; title?: string; right?: ReactNode;
  refreshing?: boolean; onRefresh?: () => void; scroll?: boolean;
}) {
  const header = title ? (
    <View style={s.header}>
      <Text style={s.h1} accessibilityRole="header">{title}</Text>
      {right}
    </View>
  ) : null;
  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={s.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.navy} /> : undefined}
        >
          {header}
          {children}
        </ScrollView>
      ) : (
        <View style={[s.content, { flex: 1 }]}>{header}{children}</View>
      )}
    </SafeAreaView>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function H2({ children }: { children: ReactNode }) {
  return <Text style={s.h2} accessibilityRole="header">{children}</Text>;
}

export function Body({ children, muted, style }: { children: ReactNode; muted?: boolean; style?: StyleProp<any> }) {
  return <Text style={[s.body, muted && s.muted, style]}>{children}</Text>;
}

export function Button({ label, onPress, variant = 'primary', loading, disabled, color, big }: {
  label: string; onPress: () => void; variant?: 'primary' | 'secondary';
  loading?: boolean; disabled?: boolean; color?: string; big?: boolean;
}) {
  const primary = variant === 'primary';
  const off = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        s.btn, big && s.btnBig,
        primary ? { backgroundColor: colors.navy } : { backgroundColor: colors.white, borderColor: color ?? colors.navy, borderWidth: 1.5 },
        (pressed || off) && { opacity: 0.6 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={primary ? colors.white : colors.navy} />
      ) : (
        <Text style={[s.btnText, big && s.btnTextBig, { color: primary ? colors.white : colors.navy }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const STATUS: Record<ReqStatus | 'in_office' | 'wfh' | 'on_leave' | 'absent' | 'checked_out', { label: string; tint: string }> = {
  pending: { label: 'Pending', tint: colors.amber },
  approved: { label: 'Approved', tint: colors.emerald },
  rejected: { label: 'Rejected', tint: colors.coral },
  cancelled: { label: 'Cancelled', tint: colors.grey },
  in_office: { label: 'In office', tint: colors.emerald },
  wfh: { label: 'WFH', tint: colors.sky },
  on_leave: { label: 'On leave', tint: colors.lilac },
  absent: { label: 'Not checked in', tint: colors.grey },
  checked_out: { label: 'Checked out', tint: colors.periwinkle },
};

// Navy text on a tinted background: never white on amber/emerald (contrast, PRD §13).
export function StatusChip({ status }: { status: keyof typeof STATUS }) {
  const { label, tint } = STATUS[status];
  return (
    <View style={[s.chip, { backgroundColor: tint + '40', borderColor: tint }]}>
      <Text style={s.chipText}>{label}</Text>
    </View>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: space.sm }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.placeholder} {...props} style={[s.input, props.multiline && { minHeight: 96, textAlignVertical: 'top' }]} accessibilityLabel={label} />
    </View>
  );
}

export function Label({ children }: { children: ReactNode }) {
  return <Text style={s.label}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <Text style={s.error} accessibilityRole="alert">{children}</Text>;
}

export function Empty({ text }: { text: string }) {
  return <Text style={[s.body, s.muted, { textAlign: 'center', paddingVertical: space.md }]}>{text}</Text>;
}

export function Loading() {
  return <ActivityIndicator color={colors.navy} style={{ marginVertical: space.lg }} />;
}

export function Segmented<T extends string>({ value, options, onChange }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void;
}) {
  return (
    <View style={s.seg} accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => onChange(o.value)} accessibilityRole="radio" accessibilityState={{ selected: on }}
            style={[s.segItem, on && { backgroundColor: colors.periwinkle }]}>
            <Text style={[s.segText, on && { fontFamily: fonts.button }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function Row({ children, onPress, style }: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  const body = <View style={[s.row, style]}>{children}</View>;
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => pressed && { opacity: 0.6 }}>{body}</Pressable>
  ) : body;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.sm, paddingBottom: space.xxl },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm, marginTop: space.xs },
  h1: { fontFamily: fonts.heading, fontSize: 26, color: colors.navy },
  h2: { fontFamily: fonts.subheading, fontSize: 18, color: colors.navy, marginBottom: space.xs },
  body: { fontFamily: fonts.body, fontSize: 15, color: colors.graphite, lineHeight: 22 },
  muted: { color: colors.muted },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.sm, marginBottom: space.sm, borderWidth: 1, borderColor: colors.lavender },
  btn: { borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center', minHeight: 48 },
  btnBig: { paddingVertical: 20, minHeight: 64 },
  btnText: { fontFamily: fonts.button, fontSize: 16 },
  btnTextBig: { fontSize: 20 },
  chip: { borderRadius: radius.pill, paddingVertical: 4, paddingHorizontal: 12, borderWidth: 1, alignSelf: 'flex-start' },
  chipText: { fontFamily: fonts.button, fontSize: 12, color: colors.navy },
  label: { fontFamily: fonts.subheading, fontSize: 14, color: colors.navy, marginBottom: 6 },
  input: { backgroundColor: colors.white, borderRadius: 12, borderWidth: 1, borderColor: colors.periwinkle, paddingHorizontal: space.sm, paddingVertical: 12, fontFamily: fonts.body, fontSize: 16, color: colors.graphite },
  error: { fontFamily: fonts.body, fontSize: 14, color: colors.danger, marginVertical: space.xs },
  seg: { flexDirection: 'row', backgroundColor: colors.lavender, borderRadius: radius.pill, padding: 4, marginBottom: space.sm },
  segItem: { flex: 1, borderRadius: radius.pill, paddingVertical: 10, alignItems: 'center' },
  segText: { fontFamily: fonts.body, fontSize: 14, color: colors.navy },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.lavender, gap: space.xs },
});
