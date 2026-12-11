import { router } from 'expo-router';
import { Bird } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { colors, fonts, radius, shadow } from '../theme';

// Pipo, the HR policy assistant: a yellow bird on navy. Opens the policy chat (policy-bot).
export function PipoMark({ size = 30 }: { size?: number }) {
  return <Bird color={colors.sunflower} fill={colors.sunflower} size={size} strokeWidth={1.5} />;
}

// Floating button, bottom-left of Home. Place it as the last child of a flex:1 View wrapping the screen.
export function PipoButton() {
  return (
    <Pressable onPress={() => router.push('/policy-bot')} accessibilityRole="button"
      accessibilityLabel="Ask Pipo, the HR policy assistant" hitSlop={6}
      style={({ pressed }) => [st.wrap, pressed && { opacity: 0.8, transform: [{ scale: 0.96 }] }]}>
      <View style={st.circle}><PipoMark /></View>
      <Text style={st.label}>Ask Pipo</Text>
    </Pressable>
  );
}

const st = StyleSheet.create({
  wrap: {
    position: 'absolute', left: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: colors.navy, borderRadius: radius.pill, paddingLeft: 6, paddingRight: 16, paddingVertical: 6, ...shadow.card,
  },
  circle: { width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  label: { fontFamily: fonts.strong, fontSize: 14, color: colors.white },
});
