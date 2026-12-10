import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Chip, Empty, ErrorText, Field, Hero, Loading, Screen, Segmented } from '../../components/ui';
import { dateLabel, initials, rangeLabel, timeIst } from '../../lib/format';
import {
  useBalances, useDecideRegularisation, useDecideRequest, usePendingApprovals, usePendingRegularisations, useWfhUsedFor,
} from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { Regularisation, Request } from '../../lib/types';
import { colors, fonts, radius, space, tints } from '../../theme';

type Filter = 'all' | 'leave' | 'wfh' | 'fix';
const PART = { full: 'full day', first_half: '1st half', second_half: '2nd half' } as const;
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Manager approvals (design page 07). RLS limits rows to the caller's reporting chain (+ all for HR);
// decide_request / decide_regularisation re-check the chain and block self-approval.
export default function Approve() {
  const reqs = usePendingApprovals();
  const fixes = usePendingRegularisations();
  const [filter, setFilter] = useState<Filter>('all');
  const leave = (reqs.data ?? []).filter((r) => r.kind === 'leave');
  const wfh = (reqs.data ?? []).filter((r) => r.kind === 'wfh');
  const fixRows = fixes.data ?? [];
  const total = leave.length + wfh.length + fixRows.length;
  const shown = filter === 'all' ? [...leave, ...wfh] : filter === 'leave' ? leave : filter === 'wfh' ? wfh : [];

  return (
    <Screen
      hero={<Hero title="Approvals" eyebrow={total ? `${total} waiting for you` : 'All caught up'} />}
      refreshing={reqs.isRefetching || fixes.isRefetching}
      onRefresh={() => { reqs.refetch(); fixes.refetch(); }}
    >
      <Segmented value={filter} onChange={setFilter} options={[
        { value: 'all', label: `All · ${total}` }, { value: 'leave', label: `Leave · ${leave.length}` },
        { value: 'wfh', label: `WFH · ${wfh.length}` }, { value: 'fix', label: `Fixes · ${fixRows.length}` },
      ]} />
      {reqs.isLoading || fixes.isLoading ? <Loading /> : reqs.error ? <ErrorText>{errorMessage(reqs.error)}</ErrorText> : (
        <>
          {shown.map((r) => <RequestCard key={r.id} r={r} />)}
          {(filter === 'all' || filter === 'fix') && fixRows.map((g) => <FixCard key={g.id} g={g} />)}
          {!shown.length && !(filter === 'all' || filter === 'fix' ? fixRows.length : 0) && <Empty text="Nothing waiting for you." />}
        </>
      )}
    </Screen>
  );
}

// Shared shell: who, when, what, why, then Approve / Reject (reject needs a comment).
function Shell({ name, when, chip, reason, extra, onDecide, pending, employeeId }: {
  name: string; when: string; chip: React.ReactNode; reason: React.ReactNode; extra?: React.ReactNode;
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
        <View style={st.avatar}><Text style={st.avatarText}>{initials(name)}</Text></View>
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
        <View style={{ flex: 1 }}><Button label="Approve" onPress={() => go(true)} loading={pending} /></View>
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
      extra={r.kind === 'wfh' ? <WfhLine r={r} /> : r.leave_type_id ? <PoolLine r={r} isPrivate={isPrivate} /> : null}
      onDecide={async (approve, note) => { await decide.mutateAsync({ id: r.id, approve, note }); }} />
  );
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
