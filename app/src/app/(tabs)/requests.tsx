import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Card, Empty, ErrorText, H2, Loading, Row, Screen, StatusChip } from '../../components/ui';
import { rangeLabel } from '../../lib/format';
import { useBalances, useMyMenstrualIds, useMyRequests, useWfhBalance } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, space } from '../../theme';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

export default function Requests() {
  const balances = useBalances();
  const mine = useMyRequests();
  const wfh = useWfhBalance();
  const menstrualIds = useMyMenstrualIds();

  return (
    <Screen
      title="Requests"
      refreshing={mine.isRefetching}
      onRefresh={() => { mine.refetch(); balances.refetch(); wfh.refetch(); menstrualIds.refetch(); }}
      right={
        <Pressable onPress={() => router.push('/request/new')} accessibilityRole="button" accessibilityLabel="New request" style={st.add} hitSlop={8}>
          <Plus color={colors.white} size={22} strokeWidth={2} />
        </Pressable>
      }
    >
      <Card>
        <H2>Leave balance</H2>
        {balances.isLoading ? <Loading /> : balances.error ? <ErrorText>{errorMessage(balances.error)}</ErrorText> : (
          <View style={st.balances}>
            {balances.data!.map((b) => (
              <View key={b.type.id} style={st.bal} accessible
                accessibilityLabel={`${b.type.name}: ${fmt(b.available)} available of ${fmt(b.quota)}. Used ${fmt(b.used)}, pending ${fmt(b.pending)}`}>
                <Text style={st.balN}>{fmt(b.available)}</Text>
                <Text style={st.balL}>{b.type.name}</Text>
                <Text style={st.balS}>of {fmt(b.quota)} · used {fmt(b.used)}{b.pending ? ` · pending ${fmt(b.pending)}` : ''}</Text>
              </View>
            ))}
          </View>
        )}
      </Card>

      {wfh.data && (
        <Card>
          <H2>WFH this month</H2>
          <View style={st.balances}>
            <View style={st.bal} accessible accessibilityLabel={`WFH: ${fmt(wfh.data.wfh_limit - Number(wfh.data.wfh_used))} left of ${wfh.data.wfh_limit}`}>
              <Text style={st.balN}>{fmt(wfh.data.wfh_limit - Number(wfh.data.wfh_used))}</Text>
              <Text style={st.balL}>WFH left</Text>
              <Text style={st.balS}>of {wfh.data.wfh_limit} per month</Text>
            </View>
            {wfh.data.menstrual_limit != null && (
              <View style={st.bal} accessible
                accessibilityLabel={`Menstrual WFH: ${fmt(wfh.data.menstrual_limit - Number(wfh.data.menstrual_used))} left of ${wfh.data.menstrual_limit}`}>
                <Text style={st.balN}>{fmt(wfh.data.menstrual_limit - Number(wfh.data.menstrual_used))}</Text>
                <Text style={st.balL}>Menstrual WFH left</Text>
                <Text style={st.balS}>of {wfh.data.menstrual_limit} · private</Text>
              </View>
            )}
          </View>
        </Card>
      )}

      <Card>
        <H2>My requests</H2>
        {mine.isLoading ? <Loading /> : mine.error ? <ErrorText>{errorMessage(mine.error)}</ErrorText> :
          !mine.data?.length ? <Empty text="No requests yet. Tap + to request WFH or leave." /> :
          mine.data.map((r) => (
            <Row key={r.id} onPress={() => router.push(`/request/${r.id}`)}>
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: fonts.button, color: colors.navy }}>
                  {menstrualIds.data?.has(r.id) ? 'Menstrual WFH' : r.kind === 'wfh' ? 'WFH' : `${r.leave_type?.name ?? ''} leave`} · {fmt(Number(r.days))} day{Number(r.days) === 1 ? '' : 's'}
                </Body>
                <Body muted>{rangeLabel(r.start_date, r.end_date)}</Body>
              </View>
              <StatusChip status={r.status} />
            </Row>
          ))}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  add: { backgroundColor: colors.navy, borderRadius: radius.pill, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  balances: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs },
  bal: { flexGrow: 1, flexBasis: '30%', backgroundColor: colors.lavender, borderRadius: 12, padding: space.xs, alignItems: 'center' },
  balN: { fontFamily: fonts.heading, fontSize: 24, color: colors.navy },
  balL: { fontFamily: fonts.subheading, fontSize: 13, color: colors.navy },
  balS: { fontFamily: fonts.body, fontSize: 11, color: colors.muted, textAlign: 'center' },
});
