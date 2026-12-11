import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { limitNote } from '../../components/ExpenseBits';
import { Body, Button, Chip, Empty, ErrorText, Field, Hero, Loading, Screen, Segmented } from '../../components/ui';
import { dateLabel, inr, rangeLabel, timeIst } from '../../lib/format';
import { useMe } from '../../lib/auth';
import {
  LONG_LEAVE_DAYS, useBalances, useDecideClaim, useDecideRegularisation, useDecideRequest, useEmployee, useExpenseCategories,
  usePendingApprovals, usePendingExpenses, usePendingRegularisations, useWfhUsedFor,
} from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { Expense, Regularisation, Request } from '../../lib/types';
import { colors, fonts, radius, space, tints } from '../../theme';
import { Avatar } from '../../components/Avatar';

type Filter = 'all' | 'leave' | 'wfh' | 'exp' | 'fix';
const PART = { full: 'full day', first_half: '1st half', second_half: '2nd half' } as const;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Manager approvals (design page 07). RLS limits rows to the caller's reporting chain (+ all for HR);
// decide_request / decide_regularisation re-check the chain and block self-approval.
export default function Approve() {
  const reqs = usePendingApprovals();
  const fixes = usePendingRegularisations();
  const claims = usePendingExpenses();
  const [filter, setFilter] = useState<Filter>('all');
  const leave = (reqs.data ?? []).filter((r) => r.kind === 'leave');
  const wfh = (reqs.data ?? []).filter((r) => r.kind === 'wfh');
  const fixRows = fixes.data ?? [];
  const expRows = claims.data ?? [];
  const total = leave.length + wfh.length + fixRows.length + expRows.length;
  const owed = expRows.reduce((s, e) => s + Number(e.amount), 0);
  const shown = filter === 'all' ? [...leave, ...wfh] : filter === 'leave' ? leave : filter === 'wfh' ? wfh : [];

  return (
    <Screen
      hero={<Hero title="Approvals" eyebrow={total ? `${total} waiting for you` : 'All caught up'} />}
      refreshing={reqs.isRefetching || fixes.isRefetching || claims.isRefetching}
      onRefresh={() => { reqs.refetch(); fixes.refetch(); claims.refetch(); }}
    >
      <Segmented value={filter} onChange={setFilter} options={[
        { value: 'all', label: `All · ${total}` }, { value: 'leave', label: `Leave · ${leave.length}` },
        { value: 'wfh', label: `WFH · ${wfh.length}` }, { value: 'exp', label: `Claims · ${expRows.length}` },
        { value: 'fix', label: `Fixes · ${fixRows.length}` },
      ]} />
      {filter === 'exp' && expRows.length > 0 && (
        <Body muted style={{ marginTop: 12 }}>{inr(owed)} waiting on you. After approving, mark them paid in Me → Finance desk.</Body>
      )}
      {reqs.isLoading || fixes.isLoading ? <Loading /> : reqs.error || claims.error ? <ErrorText>{errorMessage(reqs.error ?? claims.error)}</ErrorText> : (
        <>
          {shown.map((r) => <RequestCard key={r.id} r={r} />)}
          {(filter === 'all' || filter === 'exp') && expRows.map((e) => <ExpenseCard key={e.id} e={e} />)}
          {(filter === 'all' || filter === 'fix') && fixRows.map((g) => <FixCard key={g.id} g={g} />)}
          {!shown.length && !(filter === 'all' || filter === 'exp' ? expRows.length : 0)
            && !(filter === 'all' || filter === 'fix' ? fixRows.length : 0) && <Empty text="Nothing waiting for you." />}
        </>
      )}
    </Screen>
  );
}

// Shared shell: who, when, what, why, then Approve / Reject (reject needs a comment).
function Shell({ name, when, chip, reason, extra, onDecide, pending, employeeId, approveLabel }: {
  name: string; when: string; chip: React.ReactNode; reason: React.ReactNode; extra?: React.ReactNode; approveLabel?: string;
  onDecide: (approve: boolean, note: string) => Promise<void>; pending: boolean; employeeId: string;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function go(approve: boolean) {
    setError(null);
    if (!approve && !note.trim()) return setError('Please add a comment when rejecting.');
    try {
      await onDecide(approve, note.trim());
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <View style={st.card}>
      <Pressable onPress={() => router.push(`/profile/${employeeId}`)} accessibilityRole="button" style={st.head}>
        <Avatar id={employeeId} name={name} style={st.avatar} textStyle={st.avatarText} />
        <View style={{ flex: 1 }}>
          <Text style={st.name}>{name}</Text>
          <Text style={st.when}>{when}</Text>
        </View>
        {chip}
      </Pressable>
      <View style={{ gap: 6 }}>{reason}</View>
      {extra}
      {rejecting && <Field label="Comment for them" value={note} onChangeText={setNote} multiline maxLength={300} placeholder="Why it can't be approved" />}
      <ErrorText>{error}</ErrorText>
      <View style={st.actions}>
        <View style={{ flex: 1 }}>
          <Button label={rejecting ? 'Confirm reject' : 'Reject'} variant="secondary" color={tints.danger.fg} disabled={pending}
            onPress={() => (rejecting ? go(false) : setRejecting(true))} />
        </View>
        <View style={{ flex: 1 }}><Button label={approveLabel ?? 'Approve'} onPress={() => go(true)} loading={pending} /></View>
      </View>
    </View>
  );
}

function RequestCard({ r }: { r: Request }) {
  const decide = useDecideRequest();
  const isPrivate = Boolean(r.leave_type?.is_private);
  const when = r.start_date === r.end_date ? `${dateLabel(r.start_date)} · ${PART[r.day_part]}` : `${rangeLabel(r.start_date, r.end_date)} · ${fmt(Number(r.days))} days`;
  const chip = r.kind === 'wfh' ? <Chip label="Regular WFH" tint="info" />
    : isPrivate ? <Chip label={r.leave_type?.name ?? 'Private'} tint="rose" />
    : <Chip label={r.leave_type?.pool ? `Regular · ${r.leave_type?.name}` : r.leave_type?.name ?? 'Leave'} tint="leave" />;
  return (
    <Shell name={r.employee?.full_name ?? ''} when={when} chip={chip} employeeId={r.employee_id} pending={decide.isPending}
      reason={isPrivate ? <Body muted>Private by policy. No reason is shared.</Body> : <Body>{r.reason}</Body>}
      extra={<>
        {r.kind === 'wfh' ? <WfhLine r={r} /> : r.leave_type_id ? <PoolLine r={r} isPrivate={isPrivate} /> : null}
        {r.kind === 'leave' && <TwoStepLine r={r} />}
      </>}
      onDecide={async (approve, note) => { await decide.mutateAsync({ id: r.id, approve, note }); }} />
  );
}

// M2.6 (0022): long leave needs a second approval unless HR approves.
function TwoStepLine({ r }: { r: Request }) {
  const me = useMe();
  const first = useEmployee(r.first_approved_by);
  const hr = me.role === 'admin' || me.role === 'super_admin';
  if (r.first_approved_by) {
    return <Body muted style={{ marginTop: 6 }}>First approval by {first.data?.full_name ?? '…'}. Yours makes it final.</Body>;
  }
  if (Number(r.days) <= LONG_LEAVE_DAYS || hr) return null;
  return <Body muted style={{ marginTop: 6 }}>Over {LONG_LEAVE_DAYS} days: after you approve, it goes up one level for a second approval.</Body>;
}

// Balance after approval: pending days are already counted in `available`.
function PoolLine({ r, isPrivate }: { r: Request; isPrivate: boolean }) {
  const b = useBalances(r.employee_id).data?.bucketOf(r.leave_type_id!);
  if (!b) return null;
  return (
    <View style={st.extra}>
      <Body muted style={st.extraText}>{isPrivate ? `Separate ${fmt(b.quota)}-day allowance · doesn't touch the regular pool` : `${b.name} after approval:`}</Body>
      {!isPrivate && <Text style={st.extraN}>{fmt(b.available)} of {fmt(b.quota)}</Text>}
    </View>
  );
}

function WfhLine({ r }: { r: Request }) {
  const n = useWfhUsedFor(r.employee_id, r.start_date).data;
  if (n == null) return null;
  return (
    <View style={st.extra}>
      <Body muted style={st.extraText}>{fmt(n)} regular WFH day{n === 1 ? '' : 's'} taken or pending that month</Body>
    </View>
  );
}

function ExpenseCard({ e }: { e: Expense }) {
  const decide = useDecideClaim();
  const note = limitNote(Number(e.amount), useExpenseCategories().data?.find((c) => c.name === e.category));
  return (
    <Shell name={e.employee?.full_name ?? ''} employeeId={e.employee_id} pending={decide.isPending}
      when={`${e.kind === 'advance' ? 'Advance · ' : ''}${e.category} · ${dateLabel(e.spent_on)}`}
      chip={<Text style={st.extraN}>{inr(e.amount)}</Text>}
      reason={
        <>
          <Body>{e.description}</Body>
          <Pressable onPress={() => router.push(`/expense/${e.id}`)} accessibilityRole="button" hitSlop={6}>
            <Text style={{ fontFamily: fonts.strong, fontSize: 13, color: e.receipt_path ? colors.link : tints.warning.fg }}>
              {e.receipt_path ? 'View receipt' : 'No receipt attached · details'}
            </Text>
          </Pressable>
        </>
      }
      extra={note ? (
        <View style={[st.extra, note.over && { backgroundColor: tints.warning.bg }]}>
          <Body style={[st.extraText, { color: note.over ? tints.warning.fg : tints.success.fg }]}>{note.text}</Body>
        </View>
      ) : null}
      approveLabel={note?.over ? 'Approve anyway' : undefined}
      onDecide={async (approve, n) => { await decide.mutateAsync({ id: e.id, approve, note: n }); }} />
  );
}

function FixCard({ g }: { g: Regularisation }) {
  const decide = useDecideRegularisation();
  return (
    <Shell name={g.employee?.full_name ?? ''} employeeId={g.employee_id} pending={decide.isPending}
      when={`${g.attendance ? dateLabel(g.attendance.work_date) : ''} · missed check-out`}
      chip={<Chip label="Fix" tint="warning" />}
      reason={
        <>
          <Body>In {g.attendance ? timeIst(g.attendance.check_in_at) : '–'} · out {timeIst(g.check_out_at)} (asked)</Body>
          <Body muted>{g.reason}</Body>
        </>
      }
      onDecide={async (approve, note) => { await decide.mutateAsync({ id: g.id, approve, note }); }} />
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.sm, marginTop: 12, gap: 10, borderWidth: 1, borderColor: colors.line },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.heading, fontSize: 14, color: colors.navy },
  name: { fontFamily: fonts.strong, fontSize: 15, color: colors.graphite },
  when: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  extra: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: colors.bg, borderRadius: 14, padding: 12 },
  extraText: { flex: 1, fontSize: 13 },
  extraN: { fontFamily: fonts.strong, fontSize: 14, color: colors.navy },
  actions: { flexDirection: 'row', gap: 10 },
});
