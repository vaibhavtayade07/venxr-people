import { router, Stack, useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Body, Card, Empty, ErrorText, H2, Loading, Row, Screen, Section, s as ui } from '../components/ui';
import { useAppraisals, useCycles } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Appraisal } from '../lib/types';
import { colors, fonts, radius, tints } from '../theme';

const finalRating = (a: Appraisal) => a.calibrated_rating ?? a.rating;
const avg = (l: Appraisal[]) => {
  const r = l.map(finalRating).filter((x): x is number => x != null);
  return r.length ? (r.reduce((s, x) => s + x, 0) / r.length).toFixed(1) : '–';
};

// HR calibration view (M8 stretch): rating spread and averages across teams for one cycle.
// Ratings are changed on each appraisal (Calibrate card); this screen only compares.
export default function Calibration() {
  const { cycle } = useLocalSearchParams<{ cycle: string }>();
  const q = useAppraisals();
  const c = useCycles().data?.find((x) => x.id === cycle);
  const rows = (q.data ?? []).filter((a) => a.cycle_id === cycle);
  const rated = rows.filter((a) => finalRating(a) != null);
  const scale = c?.scale_max ?? 5;
  const counts = Array.from({ length: scale }, (_, i) => rated.filter((a) => finalRating(a) === i + 1).length);
  const max = Math.max(1, ...counts);

  const group = (key: (a: Appraisal) => string) => {
    const m = new Map<string, Appraisal[]>();
    rows.forEach((a) => m.set(key(a), [...(m.get(key(a)) ?? []), a]));
    return [...m.entries()].sort((x, y) => x[0].localeCompare(y[0]));
  };

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error) return <Screen><ErrorText>{errorMessage(q.error)}</ErrorText></Screen>;

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Stack.Screen options={{ title: c ? `Calibration · ${c.name}` : 'Calibration' }} />
      <Card>
        <H2>Rating spread</H2>
        <Body muted style={{ fontSize: 13 }}>{rated.length} of {rows.length} rated · final rating (calibrated where changed)</Body>
        {counts.map((n, i) => (
          <View key={i} style={st.barRow} accessible accessibilityLabel={`Rating ${i + 1}: ${n} people`}>
            <Text style={st.barLabel}>{i + 1}</Text>
            <View style={st.track}><View style={[st.fill, { width: `${(n / max) * 100}%` }]} /></View>
            <Text style={st.barN}>{n}</Text>
          </View>
        ))}
      </Card>

      <Section title="By department" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {!rows.length ? <Empty text="Nobody in this cycle." /> : group((a) => a.employee?.department ?? 'No department').map(([k, l], i, all) => (
          <Row key={k} style={i === all.length - 1 ? { borderBottomWidth: 0 } : undefined}>
            <Body>{k}</Body><Body muted>avg {avg(l)} · {l.filter((a) => finalRating(a) != null).length}/{l.length} rated</Body>
          </Row>
        ))}
      </View>

      <Section title="By reviewer" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {group((a) => a.reviewer?.full_name ?? 'Not reviewed yet').map(([k, l], i, all) => (
          <Row key={k} style={i === all.length - 1 ? { borderBottomWidth: 0 } : undefined}>
            <Body>{k}</Body><Body muted>avg {avg(l)} · {l.length} people</Body>
          </Row>
        ))}
      </View>

      <Section title="People" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {[...rows].sort((x, y) => (finalRating(y) ?? 0) - (finalRating(x) ?? 0)).map((a, i) => (
          <Row key={a.id} onPress={() => router.push(`/appraisal/${a.id}`)} style={i === rows.length - 1 ? { borderBottomWidth: 0 } : undefined}>
            <View style={{ flex: 1 }}>
              <Body>{a.employee?.full_name}</Body>
              <Body muted style={{ fontSize: 12 }}>{a.employee?.department ?? ''}</Body>
            </View>
            <Text style={[st.rating, a.calibrated_rating != null && { color: tints.warning.fg }]}>
              {finalRating(a) ?? '–'}{a.calibrated_rating != null ? ` (was ${a.rating})` : ''}
            </Text>
          </Row>
        ))}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  barLabel: { width: 18, fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  track: { flex: 1, height: 12, borderRadius: radius.pill, backgroundColor: colors.divider, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.navy },
  barN: { width: 24, textAlign: 'right', fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  rating: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
});
