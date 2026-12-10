import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BadgeIcon } from '../../components/BadgeIcon';
import { Body, Button, Card, Empty, ErrorText, H2, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { dateLabel, toYmd } from '../../lib/format';
import { useBadgeFeed, useDecideNomination, useNominationsToDecide } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { BadgeAward } from '../../lib/types';
import { colors, fonts, radius, space } from '../../theme';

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
    <Screen
      title="Badges"
      refreshing={feed.isRefetching}
      onRefresh={() => { feed.refetch(); toDecide.refetch(); }}
      right={
        <Pressable onPress={() => router.push('/badge/give')} accessibilityRole="button" accessibilityLabel="Give a badge" style={st.add} hitSlop={8}>
          <Plus color={colors.white} size={22} strokeWidth={2} />
        </Pressable>
      }
    >
      {isHr && <View style={{ marginBottom: space.sm }}><Button label="Manage badges" variant="secondary" onPress={() => router.push('/badge/manage')} /></View>}

      {!!toDecide.data?.length && (
        <Card>
          <H2>Nominations to approve ({toDecide.data.length})</H2>
          <ErrorText>{error}</ErrorText>
          {toDecide.data.map((a) => (
            <View key={a.id} style={st.item}>
              <AwardLine a={a} verb="nominated for" />
              <View style={st.actions}>
                <View style={{ flex: 1 }}><Button label="Approve" onPress={() => onDecide(a.id, true)} disabled={decide.isPending} /></View>
                <View style={{ flex: 1 }}><Button label="Decline" variant="secondary" color={colors.coral} onPress={() => onDecide(a.id, false)} disabled={decide.isPending} /></View>
              </View>
            </View>
          ))}
        </Card>
      )}

      <Card>
        <H2>Recent recognition</H2>
        {feed.isLoading ? <Loading /> : feed.error ? <ErrorText>{errorMessage(feed.error)}</ErrorText> :
          !feed.data?.length ? <Empty text="No badges yet. Tap + to recognise a colleague." /> :
          feed.data.map((a) => <View key={a.id} style={st.item}><AwardLine a={a} verb="received" /></View>)}
      </Card>
    </Screen>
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
  add: { backgroundColor: colors.navy, borderRadius: radius.pill, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  item: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.lavender },
  line: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start' },
  actions: { flexDirection: 'row', gap: space.xs, marginTop: space.xs },
});
