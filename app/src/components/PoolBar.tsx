import { StyleSheet, Text, View } from 'react-native';

import type { Bucket } from '../lib/queries';
import { colors, fonts, radius, tints } from '../theme';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
// One colour per pooled leave type, in bucket order (Casual, Earned, Sick…); theme tokens only.
const PART_COLORS = [colors.navy, colors.link, colors.sky, colors.lilacDot];

// Design "Regular leave pool": N of 24 days left, with a bar split by what each type has used or has pending.
export function PoolBar({ b }: { b: Bucket }) {
  const taken = b.parts.filter((p) => p.used + p.pending > 0);
  return (
    <View style={st.card} accessible
      accessibilityLabel={`${b.name}: ${fmt(b.available)} of ${fmt(b.quota)} days left. ${taken.map((p) => `${p.type.name} ${fmt(p.used + p.pending)}`).join(', ')}`}>
      <Text style={st.eyebrow}>{b.name.toUpperCase()} POOL</Text>
      <Text style={st.n}>{fmt(b.available)}<Text style={st.of}> of {fmt(b.quota)} days left</Text></Text>
      <View style={st.bar}>
        {b.parts.map((p, i) => {
          const w = b.quota ? ((p.used + p.pending) / b.quota) * 100 : 0;
          return w > 0 ? <View key={p.type.id} style={{ width: `${w}%`, backgroundColor: PART_COLORS[i % PART_COLORS.length] }} /> : null;
        })}
      </View>
      {taken.length > 0 && (
        <View style={st.legend}>
          {b.parts.map((p, i) => p.used + p.pending > 0 && (
            <View key={p.type.id} style={st.item}>
              <View style={[st.dot, { backgroundColor: PART_COLORS[i % PART_COLORS.length] }]} />
              <Text style={st.label}>{p.type.name} {fmt(p.used + p.pending)}</Text>
            </View>
          ))}
          <Text style={[st.label, { color: colors.muted }]}>used</Text>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: tints.leave.bg, borderRadius: radius.card, padding: 16, marginBottom: 16, gap: 6 },
  eyebrow: { fontFamily: fonts.strong, fontSize: 12, letterSpacing: 1, color: tints.leave.fg },
  n: { fontFamily: fonts.display, fontSize: 30, color: tints.leave.fg },
  of: { fontFamily: fonts.strong, fontSize: 15 },
  bar: { flexDirection: 'row', height: 10, borderRadius: radius.pill, backgroundColor: colors.white, overflow: 'hidden', marginTop: 4 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: 4 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  label: { fontFamily: fonts.body, fontSize: 12, color: colors.graphite },
});
