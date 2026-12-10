import { router } from 'expo-router';
import { Plus } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { RequestRow } from '../../components/RequestRow';
import { Empty, ErrorText, Hero, HeroButton, Loading, Screen, Section, s as ui } from '../../components/ui';
import { useBalances, useMyMenstrualIds, useMyRequests, useWfhBalance } from '../../lib/queries';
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

  return (
    <Screen
      hero={<Hero title="My requests" right={<HeroButton icon={Plus} label="New request" onPress={() => router.push('/request/new')} />} />}
      refreshing={mine.isRefetching}
      onRefresh={() => { mine.refetch(); balances.refetch(); wfh.refetch(); menstrualIds.refetch(); }}
    >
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
    </Screen>
  );
}

const st = StyleSheet.create({
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { flexGrow: 1, flexBasis: '30%', borderRadius: radius.tile, padding: 14 },
  tileN: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30 },
  tileL: { fontFamily: fonts.strong, fontSize: 13 },
  tileS: { fontFamily: fonts.body, fontSize: 11, opacity: 0.9 },
});
