import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Body, Card, Empty, ErrorText, H2, Loading, Row, Screen, Section, s as ui } from '../components/ui';
import { useMe } from '../lib/auth';
import { type TeamGoal, useTeamGoals } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import { colors, fonts, radius } from '../theme';

// Weighted progress of a set of agreed goals, 0–100.
const weighted = (l: TeamGoal[]) => {
  const w = l.reduce((s, g) => s + g.weight, 0);
  return w ? Math.round(l.reduce((s, g) => s + g.weight * g.progress_pct, 0) / w) : 0;
};

// Goal completion by team (M9 stretch). RLS returns the caller's reports (HR: everyone).
export default function TeamGoals() {
  const me = useMe();
  const q = useTeamGoals();
  const rows = (q.data ?? []).filter((g) => g.employee_id !== me.id);
  const byPerson = new Map<string, TeamGoal[]>();
  rows.forEach((g) => byPerson.set(g.employee_id, [...(byPerson.get(g.employee_id) ?? []), g]));
  const byDept = new Map<string, TeamGoal[]>();
  rows.forEach((g) => { const k = g.employee.department ?? 'No department'; byDept.set(k, [...(byDept.get(k) ?? []), g]); });
  const people = [...byPerson.entries()].sort((x, y) => weighted(y[1]) - weighted(x[1]));

  if (q.isLoading) return <Screen><Loading /></Screen>;
  if (q.error) return <Screen><ErrorText>{errorMessage(q.error)}</ErrorText></Screen>;

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Card>
        <H2>Team completion</H2>
        <Text style={st.big}>{weighted(rows)}%</Text>
        <Body muted style={{ fontSize: 13 }}>{rows.length} agreed goal{rows.length === 1 ? '' : 's'} across {byPerson.size} people · weighted by goal weight</Body>
      </Card>

      {byDept.size > 1 && (
        <>
          <Section title="By department" />
          <View style={[ui.card, { paddingVertical: 4 }]}>
            {[...byDept.entries()].map(([k, l], i, all) => (
              <Row key={k} style={i === all.length - 1 ? { borderBottomWidth: 0 } : undefined}>
                <Body>{k}</Body><Body muted>{weighted(l)}%</Body>
              </Row>
            ))}
          </View>
        </>
      )}

      <Section title="People" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {!people.length ? <Empty text="No agreed goals in your team yet." /> : people.map(([id, l], i) => (
          <Row key={id} onPress={() => router.push({ pathname: '/goals', params: { employee: id } })}
            style={i === people.length - 1 ? { borderBottomWidth: 0 } : undefined}>
            <View style={{ flex: 1, gap: 6 }}>
              <Body>{l[0].employee.full_name}</Body>
              <View style={st.track}><View style={[st.fill, { width: `${weighted(l)}%` }]} /></View>
            </View>
            <Text style={st.pct}>{weighted(l)}%</Text>
          </Row>
        ))}
      </View>
    </Screen>
  );
}

const st = StyleSheet.create({
  big: { fontFamily: fonts.display, fontSize: 32, color: colors.navy },
  track: { height: 8, borderRadius: radius.pill, backgroundColor: colors.divider, overflow: 'hidden', marginRight: 12 },
  fill: { height: '100%', backgroundColor: colors.emerald },
  pct: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy, width: 48, textAlign: 'right' },
});
