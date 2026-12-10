import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { colors, fonts, space } from '../theme';
import { Mark } from './ui';

const FEATURES = [
  { label: 'Check in', dot: colors.emerald },
  { label: 'Leave', dot: colors.lilacDot },
  { label: 'WFH', dot: colors.sky },
  { label: 'Badges', dot: colors.peach },
];

// Navy brand band shared by sign-in and verify (design: "Venxr People · Login").
export function AuthHero({ title, highlight, features = true }: { title: string; highlight?: string; features?: boolean }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[st.hero, { paddingTop: insets.top + 28 }]}>
      <Mark size={280} opacity={0.16} style={{ position: 'absolute', right: -70, top: -50 }} />
      <Mark size={120} color={colors.peach} opacity={0.22} style={{ position: 'absolute', left: -30, bottom: -40 }} />
      <View style={st.logo}>
        <Mark size={26} color={colors.white} opacity={1} />
        <Text style={st.logoText}>venxr</Text>
      </View>
      <Text style={st.eyebrow}>VENXR PEOPLE</Text>
      <Text style={st.h1} accessibilityRole="header">
        {title}{highlight ? <Text style={{ color: colors.peach }}> {highlight}</Text> : null}
      </Text>
      {features && (
        <View style={st.chips}>
          {FEATURES.map((f) => (
            <View key={f.label} style={st.chip}>
              <View style={[st.dot, { backgroundColor: f.dot }]} />
              <Text style={st.chipText}>{f.label}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  hero: { backgroundColor: colors.navy, borderBottomLeftRadius: 32, borderBottomRightRadius: 32, paddingHorizontal: space.md, paddingBottom: space.lg, overflow: 'hidden', gap: 14 },
  logo: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
  logoText: { fontFamily: fonts.display, fontSize: 26, letterSpacing: -0.5, color: colors.white },
  eyebrow: { fontFamily: fonts.subheading, fontSize: 12, letterSpacing: 3, color: colors.sky },
  h1: { fontFamily: fonts.display, fontSize: 31, lineHeight: 37, letterSpacing: -0.6, color: colors.white },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.10)' },
  dot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontFamily: fonts.body, fontSize: 12, color: colors.white },
});
