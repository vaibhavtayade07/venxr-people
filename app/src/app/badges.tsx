import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BadgeIcon } from '../components/BadgeIcon';
import { Body, Button, Card, Empty, ErrorText, H2, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { dateLabel, toYmd } from '../lib/format';
import { useBadgeFeed, useBadgesThisMonth, useDecideNomination, useNominationsToDecide } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { BadgeAward } from '../lib/types';
import { colors, fonts, radius, space, tints } from '../theme';

export default function Badges() {
  const me = useMe();
  const feed = useBadgeFeed();
  const toDecide = useNominationsToDecide();
  const decide = useDecideNomination();
  const [error, setError] = useState<string | null>(null);
  const isHr = me.role === 'admin' || me.role === 'super_admin';

  function onDecide(id: string, approve: boolean) {
    setError(null);
    decide.mutate({ id, approve }, { onError: (e) => setError(errorMessage(e)) });
  }

  return (
    <Screen refreshing={feed.isRefetching} onRefresh={() => { feed.refetch(); toDecide.refetch(); }}>
      <View style={{ gap: space.xs, marginBottom: space.sm }}>
        <Button label="Give a badge" onPress={() => router.push('/badge/give')} />
        {isHr && <Button label="Manage badges" variant="secondary" onPress={() => router.push('/badge/manage')} />}
      </View>

      {!!toDecide.data?.length && (
        <Card>
          <H2>Nominations to approve ({toDecide.data.length})</H2>
          <ErrorText>{error}</ErrorText>
          {toDecide.data.map((a) => (
            <View key={a.id} style={st.item}>
              <AwardLine a={a} verb="nominated for" />
              <View style={st.actions}>
                <View style={{ flex: 1 }}><Button label="Approve" onPress={() => onDecide(a.id, true)} disabled={decide.isPending} /></View>
                <View style={{ flex: 1 }}><Button label="Decline" variant="secondary" color={tints.danger.fg} onPress={() => onDecide(a.id, false)} disabled={decide.isPending} /></View>
              </View>
            </View>
          ))}
        </Card>
      )}

      <Leaderboard />

      <Card>
        <H2>Recent recognition</H2>
        {feed.isLoading ? <Loading /> : feed.error ? <ErrorText>{errorMessage(feed.error)}</ErrorText> :
          !feed.data?.length ? <Empty text="No badges yet. Tap + to recognise a colleague." /> :
          feed.data.map((a) => <View key={a.id} style={st.item}><AwardLine a={a} verb="received" /></View>)}
      </Card>
    </Screen>
  );
}

// M4.5: most badges received this month.
function Leaderboard() {
  const q = useBadgesThisMonth();
  const counts = new Map<string, { name: string; n: number }>();
  for (const a of q.data ?? []) {
    const c = counts.get(a.employee_id) ?? { name: a.employee?.full_name ?? '', n: 0 };
    counts.set(a.employee_id, { ...c, n: c.n + 1 });
  }
  const top = [...counts.entries()].sort((a, b) => b[1].n - a[1].n || a[1].name.localeCompare(b[1].name)).slice(0, 5);
  const month = new Date().toLocaleDateString('en-IN', { month: 'long', timeZone: 'Asia/Kolkata' });
  return (
    <Card>
      <H2>Leaderboard · {month}</H2>
      {q.isLoading ? <Loading /> : !top.length ? <Body muted>No badges yet this month.</Body> : top.map(([id, c], i) => (
        <Pressable key={id} onPress={() => router.push(`/profile/${id}`)} accessibilityRole="button"
          accessibilityLabel={`Number ${i + 1}, ${c.name}, ${c.n} badges`} style={st.rank}>
          <Body style={st.rankN}>{i + 1}</Body>
          <Body style={{ flex: 1, fontFamily: fonts.strong, color: colors.navy }}>{c.name}</Body>
          <Body muted>{c.n} {c.n === 1 ? 'badge' : 'badges'}</Body>
        </Pressable>
      ))}
    </Card>
  );
}

function AwardLine({ a, verb }: { a: BadgeAward; verb: string }) {
  return (
    <Pressable onPress={() => router.push(`/profile/${a.employee_id}`)} accessibilityRole="button" style={st.line}>
      <BadgeIcon icon={a.badge?.icon ?? 'award'} />
      <View style={{ flex: 1 }}>
        <Body style={{ color: colors.navy }}>
          <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{a.employee?.full_name}</Body> {verb}{' '}
          <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{a.badge?.name}</Body>
        </Body>
        <Body>“{a.citation}”</Body>
        <Body muted>from {a.giver?.full_name} · {dateLabel(toYmd(new Date(a.created_at)))}</Body>
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  rank: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.divider },
  rankN: { width: 22, fontFamily: fonts.heading, color: colors.navy, textAlign: 'center' },
  item: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.lavender },
  line: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  actions: { flexDirection: 'row', gap: space.xs, marginTop: space.xs },
});
