import type { LucideIcon } from 'lucide-react-native';
import { ChevronRight } from 'lucide-react-native';
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import type { ExpenseStatus, ReqStatus } from '../lib/types';
import { colors, fonts, radius, shadow, space, tints } from '../theme';

type Tint = keyof typeof tints;

// The Venxr asterisk mark, used as a faint decoration on navy bands.
export function Mark({ size, color = colors.sky, opacity = 0.14, style }: {
  size: number; color?: string; opacity?: number; style?: StyleProp<ViewStyle>;
}) {
  return (
    <View pointerEvents="none" style={style}>
      <Svg width={size} height={size} viewBox="0 0 100 100" fill="none">
        <Path d="M50 12v76M17 31l66 38M17 69l66-38" stroke={color} strokeOpacity={opacity} strokeWidth={13} strokeLinecap="round" />
      </Svg>
    </View>
  );
}

// Navy band at the top of tab screens. `overlap` leaves room for the first card to sit over its bottom edge.
// `underHeader`: the screen already has the native navy header, so skip the status-bar inset.
export function Hero({ title, eyebrow, right, overlap, underHeader, children }: {
  title?: string; eyebrow?: string; right?: ReactNode; overlap?: boolean; underHeader?: boolean; children?: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[s.hero, { paddingTop: underHeader ? space.xs : insets.top + space.sm, paddingBottom: overlap ? 96 : space.md }]}>
      <Mark size={220} style={{ position: 'absolute', right: -50, top: insets.top }} />
      {(title || right) && (
        <View style={s.heroRow}>
          <View style={{ flex: 1 }}>
            {eyebrow ? <Text style={s.eyebrow}>{eyebrow}</Text> : null}
            {title ? <Text style={s.h1} accessibilityRole="header">{title}</Text> : null}
          </View>
          {right}
        </View>
      )}
      {children}
    </View>
  );
}

export function Screen({ children, title, right, refreshing, onRefresh, scroll = true, hero }: {
  children: ReactNode; title?: string; right?: ReactNode;
  refreshing?: boolean; onRefresh?: () => void; scroll?: boolean;
  /** Custom top band; replaces the default title band. */
  hero?: ReactNode;
}) {
  // Stack screens (no title) get the native navy header instead of a band.
  const top = hero ?? (title ? <Hero title={title} right={right} /> : null);
  const body = <View style={s.content}>{children}</View>;
  return (
    <View style={s.screen}>
      {scroll ? (
        <ScrollView
          contentContainerStyle={{ paddingBottom: space.xxl }}
          keyboardShouldPersistTaps="handled"
          refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.navy} /> : undefined}
        >
          {top}
          {body}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>{top}{body}</View>
      )}
    </View>
  );
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function H2({ children }: { children: ReactNode }) {
  return <Text style={s.h2} accessibilityRole="header">{children}</Text>;
}

// Section title outside cards, with an optional text link on the right ("View all").
export function Section({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <View style={s.section}>
      <Text style={[s.h2, { marginBottom: 0 }]} accessibilityRole="header">{title}</Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="link" hitSlop={8}><Text style={s.link}>{action}</Text></Pressable>
      ) : null}
    </View>
  );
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
  const fg = primary ? colors.white : color ?? colors.navy;
  return (
    <Pressable
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      style={({ pressed }) => [
        s.btn, big && s.btnBig,
        primary ? { backgroundColor: color ?? colors.navy } : { backgroundColor: colors.white, borderColor: color ?? colors.navy, borderWidth: 1.5 },
        (pressed || off) && { opacity: 0.6 },
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : <Text style={[s.btnText, big && s.btnTextBig, { color: fg }]}>{label}</Text>}
    </Pressable>
  );
}

const STATUS: Record<ReqStatus | ExpenseStatus | 'in_office' | 'wfh' | 'on_leave' | 'absent' | 'checked_out', { label: string; tint: Tint }> = {
  pending: { label: 'Pending', tint: 'warning' },
  approved: { label: 'Approved', tint: 'success' },
  rejected: { label: 'Rejected', tint: 'danger' },
  cancelled: { label: 'Cancelled', tint: 'neutral' },
  submitted: { label: 'Submitted', tint: 'warning' },
  paid: { label: 'Paid', tint: 'success' },
  withdrawn: { label: 'Withdrawn', tint: 'neutral' },
  in_office: { label: 'In office', tint: 'success' },
  wfh: { label: 'WFH', tint: 'info' },
  on_leave: { label: 'On leave', tint: 'leave' },
  absent: { label: 'Not in yet', tint: 'neutral' },
  checked_out: { label: 'Checked out', tint: 'neutral' },
};

// Soft tinted pill with dark text of the same hue (never white on pastel).
export function Chip({ label, tint, dot }: { label: string; tint: Tint; dot?: string }) {
  const t = tints[tint];
  return (
    <View style={[s.chip, { backgroundColor: t.bg }]}>
      {dot ? <View style={[s.dot, { backgroundColor: dot }]} /> : null}
      <Text style={[s.chipText, { color: t.fg }]}>{label}</Text>
    </View>
  );
}

export function StatusChip({ status, label }: { status: keyof typeof STATUS; label?: string }) {
  const { label: l, tint } = STATUS[status];
  return <Chip label={label ?? l} tint={tint} />;
}

// Round outlined button for the navy band (bell, +). `count` shows a coral badge.
export function HeroButton({ icon: Icon, label, onPress, count }: { icon: LucideIcon; label: string; onPress: () => void; count?: number }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={8}
      style={({ pressed }) => [s.heroBtn, pressed && { opacity: 0.6 }]}>
      <Icon color={colors.white} size={22} strokeWidth={2} />
      {count ? <View style={s.count}><Text style={s.countText}>{count > 9 ? '9+' : count}</Text></View> : null}
    </Pressable>
  );
}

// Rounded square with a tinted background, holding an outlined icon.
export function IconTile({ icon: Icon, tint, size = 40 }: { icon: LucideIcon; tint: Tint; size?: number }) {
  const t = tints[tint];
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon color={t.fg} size={size * 0.48} strokeWidth={2} />
    </View>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={{ marginBottom: space.sm }}>
      <Text style={s.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.placeholder} {...props} style={[s.input, props.multiline && { minHeight: 104, paddingTop: 14, textAlignVertical: 'top' }]} accessibilityLabel={label} />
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
            style={[s.segItem, on && s.segOn]}>
            <Text style={[s.segText, options.length > 4 && { fontSize: 12 }, on && { fontFamily: fonts.strong }]} numberOfLines={1}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// A tappable row ends in a chevron so it reads as a link, not a plain list item.
export function Row({ children, onPress, style }: { children: ReactNode; onPress?: () => void; style?: StyleProp<ViewStyle> }) {
  const body = onPress ? (
    <View style={[s.row, style]}>
      <View style={s.rowInner}>{children}</View>
      <ChevronRight color={colors.muted} size={18} />
    </View>
  ) : <View style={[s.row, style]}>{children}</View>;
  return onPress ? (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => pressed && { opacity: 0.6 }}>{body}</Pressable>
  ) : body;
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  content: { paddingHorizontal: space.sm, paddingTop: space.sm },
  hero: { backgroundColor: colors.navy, paddingHorizontal: 20, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, overflow: 'hidden' },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  heroBtn: { width: 46, height: 46, borderRadius: 23, borderWidth: 1, borderColor: 'rgba(255,255,255,0.22)', alignItems: 'center', justifyContent: 'center' },
  count: { position: 'absolute', top: -3, right: -3, minWidth: 20, height: 20, borderRadius: radius.pill, backgroundColor: colors.coral, borderWidth: 2, borderColor: colors.navy, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  countText: { fontFamily: fonts.strong, fontSize: 11, color: colors.white },
  eyebrow: { fontFamily: fonts.body, fontSize: 14, color: colors.sky, marginBottom: 4 },
  h1: { fontFamily: fonts.display, fontSize: 28, letterSpacing: -0.5, color: colors.white },
  h2: { fontFamily: fonts.heading, fontSize: 18, color: colors.navy, marginBottom: space.xs },
  section: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginTop: space.md, marginBottom: 12, paddingHorizontal: 4 },
  link: { fontFamily: fonts.strong, fontSize: 13, color: colors.link },
  body: { fontFamily: fonts.body, fontSize: 14, color: colors.graphite, lineHeight: 21 },
  muted: { color: colors.muted },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: 18, marginBottom: 12, borderWidth: 1, borderColor: colors.line },
  btn: { borderRadius: radius.pill, paddingHorizontal: space.md, alignItems: 'center', justifyContent: 'center', height: 52 },
  btnBig: { height: 58 },
  btnText: { fontFamily: fonts.button, fontSize: 16 },
  btnTextBig: { fontSize: 18 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: radius.pill, paddingVertical: 4, paddingHorizontal: 10, alignSelf: 'flex-start' },
  chipText: { fontFamily: fonts.strong, fontSize: 12 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { fontFamily: fonts.subheading, fontSize: 14, color: colors.navy, marginBottom: 8 },
  input: { backgroundColor: colors.white, borderRadius: radius.input, borderWidth: 1.5, borderColor: colors.periwinkle, paddingHorizontal: 18, minHeight: 52, justifyContent: 'center', fontFamily: fonts.body, fontSize: 16, color: colors.graphite },
  error: { fontFamily: fonts.body, fontSize: 14, color: colors.danger, marginVertical: space.xs },
  seg: { flexDirection: 'row', backgroundColor: colors.lavender, borderRadius: radius.pill, padding: 4, marginBottom: space.sm },
  segItem: { flex: 1, borderRadius: radius.pill, paddingVertical: 11, alignItems: 'center' },
  segOn: { backgroundColor: colors.white, ...shadow.card, shadowOpacity: 0.08, elevation: 2 },
  segText: { fontFamily: fonts.body, fontSize: 14, color: colors.navy },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.divider, gap: 12 },
  rowInner: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  rowLabel: { fontFamily: fonts.strong, fontSize: 15, color: colors.navy },
});
