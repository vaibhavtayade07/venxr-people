import { router, useLocalSearchParams } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { ExpenseRow } from '../../components/ExpenseBits';
import { RequestRow } from '../../components/RequestRow';
import { Button, Empty, ErrorText, Hero, HeroButton, Loading, Screen, Section, Segmented, s as ui } from '../../components/ui';
import { inr } from '../../lib/format';
import { useBalances, useMyExpenses, useMyMenstrualIds, useMyRequests, useWfhBalance } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, tints } from '../../theme';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

function Tile({ n, label, sub, tint, a11y }: { n: string; label: string; sub: string; tint: keyof typeof tints; a11y: string }) {
  const t = tints[tint];
  return (
    <View style={[st.tile, { backgroundColor: t.bg }]} accessible accessibilityLabel={a11y}>
      <Text style={[st.tileN, { color: t.fg }]}>{n}</Text>
      <Text style={[st.tileL, { color: t.fg }]}>{label}</Text>
      <Text style={[st.tileS, { color: t.fg }]}>{sub}</Text>
    </View>
  );
}

export default function Requests() {
  const balances = useBalances();
  const mine = useMyRequests();
  const wfh = useWfhBalance();
  const menstrualIds = useMyMenstrualIds();
  const rows = mine.data ?? [];
  const params = useLocalSearchParams<{ tab?: string }>();
  const [tab, setTab] = useState<'time' | 'expenses'>(params.tab === 'expenses' ? 'expenses' : 'time');
  const expenses = useMyExpenses();

  return (
    <Screen
      hero={<Hero title="My requests" right={
        <HeroButton icon={Plus} label={tab === 'expenses' ? 'New expense claim' : 'New request'}
          onPress={() => router.push(tab === 'expenses' ? '/expense/new' : '/request/new')} />
      } />}
      refreshing={mine.isRefetching || expenses.isRefetching}
      onRefresh={() => { mine.refetch(); balances.refetch(); wfh.refetch(); menstrualIds.refetch(); expenses.refetch(); }}
    >
      <Segmented value={tab} onChange={setTab} options={[
        { value: 'time', label: 'Leave & WFH' },
        { value: 'expenses', label: `Expenses${expenses.data?.length ? ` · ${expenses.data.length}` : ''}` },
      ]} />
      {tab === 'expenses' ? <MyExpenses q={expenses} /> : <>
      <Section title="Leave left this year" />
      {balances.isLoading ? <Loading /> : balances.error ? <ErrorText>{errorMessage(balances.error)}</ErrorText> : (
        <View style={st.tiles}>
          {balances.data!.buckets.map((b) => (
            <Tile key={b.key} tint={b.isPrivate ? 'rose' : 'leave'} n={fmt(b.available)} label={b.name}
              sub={`of ${fmt(b.quota)}${b.pending ? ` · ${fmt(b.pending)} pending` : ''}${b.isPrivate ? ' · private' : ''}`}
              a11y={`${b.name}: ${fmt(b.available)} available of ${fmt(b.quota)}. Used ${fmt(b.used)}, pending ${fmt(b.pending)}`} />
          ))}
        </View>
      )}

      {wfh.data && (
        <>
          <Section title="WFH this month" />
          <View style={st.tiles}>
            <Tile tint="info" n={fmt(wfh.data.wfh_limit - Number(wfh.data.wfh_used))} label="WFH left" sub={`of ${wfh.data.wfh_limit} per month`}
              a11y={`WFH: ${fmt(wfh.data.wfh_limit - Number(wfh.data.wfh_used))} left of ${wfh.data.wfh_limit}`} />
            {wfh.data.menstrual_limit != null && (
              <Tile tint="rose" n={fmt(wfh.data.menstrual_limit - Number(wfh.data.menstrual_used))} label="Menstrual WFH" sub={`of ${wfh.data.menstrual_limit} · private`}
                a11y={`Menstrual WFH: ${fmt(wfh.data.menstrual_limit - Number(wfh.data.menstrual_used))} left of ${wfh.data.menstrual_limit}`} />
            )}
          </View>
        </>
      )}

      <Section title="History" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {mine.isLoading ? <Loading /> : mine.error ? <ErrorText>{errorMessage(mine.error)}</ErrorText> :
          !rows.length ? <Empty text="No requests yet. Tap + to request WFH or leave." /> :
          rows.map((r, i) => <RequestRow key={r.id} r={r} menstrual={menstrualIds.data?.has(r.id)} last={i === rows.length - 1} />)}
      </View>
      </>}
    </Screen>
  );
}

// Design page 11: money in progress and paid so far, then every claim with its status story.
function MyExpenses({ q }: { q: ReturnType<typeof useMyExpenses> }) {
  const rows = q.data ?? [];
  const open = rows.filter((e) => e.status === 'submitted' || e.status === 'approved');
  const paid = rows.filter((e) => e.status === 'paid');
  const sum = (list: typeof rows) => list.reduce((s, e) => s + Number(e.amount), 0);
  const claims = (n: number) => `${n} claim${n === 1 ? '' : 's'}`;
  return (
    <>
      <View style={[st.tiles, { marginTop: 16 }]}>
        <Tile tint="warning" n={inr(sum(open))} label="In progress" sub={claims(open.length)} a11y={`In progress: ${inr(sum(open))}, ${claims(open.length)}`} />
        <Tile tint="success" n={inr(sum(paid))} label="Paid so far" sub={claims(paid.length)} a11y={`Paid so far: ${inr(sum(paid))}, ${claims(paid.length)}`} />
      </View>
      <View style={{ marginTop: 12 }}><Button label="New expense claim" onPress={() => router.push('/expense/new')} /></View>
      <Section title="Claims" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
          !rows.length ? <Empty text="No claims yet. Photograph a receipt to claim money you spent for work." /> :
          rows.map((e, i) => <ExpenseRow key={e.id} e={e} last={i === rows.length - 1} />)}
      </View>
    </>
  );
}

const st = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '30%', borderRadius: radius.tile, padding: 14 },
  tileN: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30 },
  tileL: { fontFamily: fonts.strong, fontSize: 13 },
  tileS: { fontFamily: fonts.body, fontSize: 11, opacity: 0.9 },
});
