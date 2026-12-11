import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { ChevronLeft, ChevronRight, Square, SquareCheck } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { ExpenseRow, expenseRef } from '../components/ExpenseBits';
import { Body, Button, Empty, ErrorText, Field, Loading, Screen, Segmented, s as ui } from '../components/ui';
import { isManagerOrAdmin, useMe } from '../lib/auth';
import { dateLabel, inr, todayIst } from '../lib/format';
import { useFinanceExpenses, useHasReports, usePayClaims, useSendBackClaim } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Expense } from '../lib/types';
import { colors, fonts, radius, space, tints } from '../theme';
import { Avatar } from '../components/Avatar';

type Tab = 'pay' | 'managers' | 'paid' | 'rejected';

function monthRange(ym: string) {
  const [y, m] = ym.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}
function shiftMonth(ym: string, n: number) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return d.toISOString().slice(0, 7);
}
const monthName = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const csvCell = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;

// Finance desk (design page 14). Since 0009 the claimant's manager line approves and pays, so this lists the
// claims of the caller's team (HR also sees people with no manager). Open claims show whatever the month;
// paid and rejected ones, and the CSV, follow the chosen month (by date spent). The server checks the role.
export default function FinanceDesk() {
  const me = useMe();
  const { data: hasReports } = useHasReports();
  const allowed = isManagerOrAdmin(me, Boolean(hasReports));
  const [ym, setYm] = useState(todayIst().slice(0, 7));
  const { from, to } = monthRange(ym);
  const q = useFinanceExpenses(from, to);
  const pay = usePayClaims();
  const [tab, setTab] = useState<Tab>('pay');
  const [skip, setSkip] = useState<Set<string>>(new Set());   // to-pay claims the user unticked
  const [error, setError] = useState<string | null>(null);

  const rows = (q.data ?? []).filter((e) => e.employee_id !== me.id);   // your own claims go to your manager
  const inMonth = (e: Expense) => e.spent_on >= from && e.spent_on <= to;
  const lists = useMemo(() => ({
    pay: rows.filter((e) => e.status === 'approved' && !e.advance_id), // claims against an advance are covered when it is settled
    managers: rows.filter((e) => e.status === 'submitted'),
    paid: rows.filter((e) => e.status === 'paid' && inMonth(e)),
    rejected: rows.filter((e) => e.status === 'rejected' && inMonth(e)),
  }), [rows, from, to]);   // eslint-disable-line react-hooks/exhaustive-deps
  const sum = (l: Expense[]) => l.reduce((s, e) => s + Number(e.amount), 0);
  const selected = lists.pay.filter((e) => !skip.has(e.id));

  if (!allowed) return <Screen><Empty text="The Finance desk is for managers: it lists your team's claims." /></Screen>;

  function payNow(list: Expense[]) {
    setError(null);
    Alert.alert(`Mark ${list.length} claim${list.length === 1 ? '' : 's'} paid?`, `${inr(sum(list))} in total. Each person is told it is paid.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Mark paid', onPress: () => pay.mutate(list.map((e) => e.id), { onError: (x) => setError(errorMessage(x)) }) },
    ]);
  }

  async function exportCsv() {
    setError(null);
    try {
      const month = rows.filter(inMonth);
      const head = ['Claim', 'Employee', 'Department', 'Category', 'Amount', 'Date spent', 'Status', 'Decided by', 'Paid on', 'Receipt', 'Description'];
      const body = month.map((e) => [expenseRef(e), e.employee?.full_name, e.employee?.department, e.category, Number(e.amount).toFixed(2),
        e.spent_on, e.status, e.decider?.full_name, e.paid_at?.slice(0, 10), e.receipt_path ? 'yes' : 'no', e.description].map(csvCell).join(','));
      const file = new File(Paths.cache, `venxr-expenses-${ym}.csv`);
      file.create({ overwrite: true });
      await file.write([head.join(','), ...body].join('\n'));
      await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', dialogTitle: 'Export expenses' });
    } catch (x) {
      setError(errorMessage(x));
    }
  }

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <View style={st.month}>
        <Pressable onPress={() => setYm(shiftMonth(ym, -1))} accessibilityRole="button" accessibilityLabel="Previous month" hitSlop={10}>
          <ChevronLeft color={colors.navy} size={24} />
        </Pressable>
        <Text style={st.monthText}>{monthName(ym)}</Text>
        <Pressable onPress={() => setYm(shiftMonth(ym, 1))} disabled={ym >= todayIst().slice(0, 7)} accessibilityRole="button"
          accessibilityLabel="Next month" hitSlop={10} style={ym >= todayIst().slice(0, 7) && { opacity: 0.3 }}>
          <ChevronRight color={colors.navy} size={24} />
        </Pressable>
      </View>

      <View style={st.tiles}>
        <Total tint="warning" label="To pay" list={lists.pay} sum={sum} />
        <Total tint="info" label="With managers" list={lists.managers} sum={sum} />
        <Total tint="success" label="Paid" list={lists.paid} sum={sum} />
      </View>

      <Segmented value={tab} onChange={setTab} options={[
        { value: 'pay', label: `To pay · ${lists.pay.length}` }, { value: 'managers', label: `Managers · ${lists.managers.length}` },
        { value: 'paid', label: `Paid · ${lists.paid.length}` }, { value: 'rejected', label: `Rejected · ${lists.rejected.length}` },
      ]} />
      <ErrorText>{error}</ErrorText>

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> : tab === 'pay' ? (
        <>
          {!lists.pay.length && <Empty text="Nothing to pay right now." />}
          {lists.pay.map((e) => (
            <PayCard key={e.id} e={e} on={!skip.has(e.id)}
              toggle={() => setSkip((s) => { const n = new Set(s); if (n.has(e.id)) n.delete(e.id); else n.add(e.id); return n; })}
              onPay={() => payNow([e])} paying={pay.isPending} />
          ))}
          {selected.length > 1 && (
            <View style={st.bar}>
              <View style={{ flex: 1 }}>
                <Text style={st.barTop}>{selected.length} selected</Text>
                <Text style={st.barN}>{inr(sum(selected))}</Text>
              </View>
              <View style={{ flex: 1 }}><Button label="Mark all paid" onPress={() => payNow(selected)} loading={pay.isPending} /></View>
            </View>
          )}
        </>
      ) : (
        <View style={[ui.card, { paddingVertical: 4 }]}>
          {!lists[tab].length ? <Empty text="No claims here." /> :
            lists[tab].map((e, i) => <ExpenseRow key={e.id} e={e} who last={i === lists[tab].length - 1} />)}
        </View>
      )}

      <View style={{ marginTop: space.md }}>
        <Button label={`Export ${monthName(ym)} as CSV`} variant="secondary" onPress={exportCsv} disabled={!rows.some(inMonth)} />
      </View>
    </Screen>
  );
}

function Total({ tint, label, list, sum }: { tint: keyof typeof tints; label: string; list: Expense[]; sum: (l: Expense[]) => number }) {
  return (
    <View style={[st.tile, { backgroundColor: tints[tint].bg }]} accessible accessibilityLabel={`${label}: ${inr(sum(list))}, ${list.length} claims`}>
      <Text style={[st.tileL, { color: tints[tint].fg }]}>{label}</Text>
      <Text style={[st.tileN, { color: tints[tint].fg }]} numberOfLines={1} adjustsFontSizeToFit>{inr(sum(list))}</Text>
      <Text style={[st.tileL, { color: tints[tint].fg }]}>{list.length} claim{list.length === 1 ? '' : 's'}</Text>
    </View>
  );
}

function PayCard({ e, on, toggle, onPay, paying }: {
  e: Expense; on: boolean; toggle: () => void; onPay: () => void; paying: boolean;
}) {
  const sendBack = useSendBackClaim();
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const Box = on ? SquareCheck : Square;

  async function back() {
    setError(null);
    if (!note.trim()) return setError('Please add a reason.');
    try {
      await sendBack.mutateAsync({ id: e.id, note: note.trim() });
    } catch (x) {
      setError(errorMessage(x));
    }
  }

  return (
    <View style={st.card}>
      <View style={st.head}>
        <Pressable onPress={toggle} accessibilityRole="checkbox" accessibilityState={{ checked: on }} hitSlop={8}>
          <Box color={colors.navy} size={22} strokeWidth={2} />
        </Pressable>
        <Avatar id={e.employee_id} name={e.employee?.full_name ?? ''} style={st.avatar} textStyle={st.avatarText} />
        <View style={{ flex: 1 }}>
          <Text style={st.name}>{e.employee?.full_name}</Text>
          <Text style={st.sub}>{e.kind === 'advance' ? 'Advance · ' : ''}{e.category} · {dateLabel(e.spent_on)} · {expenseRef(e)}</Text>
        </View>
        <Text style={st.amount}>{inr(e.amount)}</Text>
      </View>
      <Body muted style={{ fontSize: 13 }}>
        Approved{e.decider ? ` by ${e.decider.full_name}` : ''}{e.decided_at ? ` · ${dateLabel(e.decided_at.slice(0, 10))}` : ''}
        {e.receipt_path ? '' : ' · no receipt'}
      </Body>
      {sending && <Field label="Reason for sending back" value={note} onChangeText={setNote} multiline maxLength={300} placeholder="Receipt date doesn't match" />}
      <ErrorText>{error}</ErrorText>
      {(
        <View style={st.actions}>
          <View style={{ flex: 1 }}>
            <Button label={sending ? 'Confirm send back' : 'Send back'} variant="secondary" color={tints.danger.fg}
              onPress={() => (sending ? back() : setSending(true))} loading={sendBack.isPending} />
          </View>
          <View style={{ flex: 1 }}><Button label="Mark paid" onPress={onPay} disabled={paying} /></View>
        </View>
      )}
    </View>
  );
}

const st = StyleSheet.create({
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  monthText: { fontFamily: fonts.heading, fontSize: 18, color: colors.navy },
  tiles: { flexDirection: 'row', gap: 8, marginBottom: space.sm },
  tile: { flex: 1, borderRadius: radius.tile, padding: 12, gap: 2 },
  tileN: { fontFamily: fonts.display, fontSize: 18 },
  tileL: { fontFamily: fonts.body, fontSize: 11 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.sm, marginTop: 12, gap: 10, borderWidth: 1, borderColor: colors.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.heading, fontSize: 13, color: colors.navy },
  name: { fontFamily: fonts.strong, fontSize: 14, color: colors.graphite },
  sub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  amount: { fontFamily: fonts.heading, fontSize: 16, color: colors.navy },
  actions: { flexDirection: 'row', gap: 10 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.lavender, borderRadius: radius.card, padding: 14, marginTop: 16 },
  barTop: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  barN: { fontFamily: fonts.display, fontSize: 20, color: colors.navy },
});
