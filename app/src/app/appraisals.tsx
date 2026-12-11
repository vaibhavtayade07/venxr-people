import { router } from 'expo-router';
import { Square, SquareCheck } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { DateField } from '../components/DateField';
import { Body, Button, Card, Chip, Empty, ErrorText, Field, H2, Label, Loading, Row, Screen, Section, Segmented, s as ui } from '../components/ui';
import { isManagerOrAdmin, useMe } from '../lib/auth';
import { addDays, dateLabel, todayIst } from '../lib/format';
import { useActiveEmployees, useAppraisals, useCloseCycle, useCreateCycle, useCycles, useGivePeer, useHasReports, useMyPeerRequests } from '../lib/queries';
import type { PeerRequest } from '../lib/types';
import { errorMessage } from '../lib/supabase';
import { APPRAISAL_STATUS } from '../components/appraisalStatus';
import type { Appraisal } from '../lib/types';
import { colors, fonts, space } from '../theme';

// M8 appraisals (0010): yours, your team's (RLS: manager line; HR sees all) and, for HR, cycles.
export default function Appraisals() {
  const me = useMe();
  const isHr = me.role === 'admin' || me.role === 'super_admin';
  const { data: hasReports } = useHasReports();
  const showTeam = isManagerOrAdmin(me, Boolean(hasReports));
  const q = useAppraisals();
  const cycles = useCycles();
  const rows = q.data ?? [];
  const mine = rows.filter((a) => a.employee_id === me.id);
  const team = rows.filter((a) => a.employee_id !== me.id && a.status !== 'closed')
    .sort((x, y) => Number(y.status === 'manager_review') - Number(x.status === 'manager_review'));

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => { q.refetch(); cycles.refetch(); }}>
      <View style={[ui.card, { paddingVertical: 4 }]}>
        <Row onPress={() => router.push('/goals')}><Body style={ui.rowLabel}>My goals</Body><Body muted>Agree · progress</Body></Row>
        <Row onPress={() => router.push('/checkins')}><Body style={ui.rowLabel}>1:1 check-ins</Body><Body muted>Monthly notes</Body></Row>
        <Row onPress={() => router.push('/feedback')} style={!showTeam ? { borderBottomWidth: 0 } : undefined}>
          <Body style={ui.rowLabel}>Feedback</Body><Body muted>Praise · suggestions</Body>
        </Row>
        {showTeam && (
          <Row onPress={() => router.push('/team-goals')} style={{ borderBottomWidth: 0 }}><Body style={ui.rowLabel}>Team goals</Body><Body muted>Completion</Body></Row>
        )}
      </View>

      <PeerRequests />

      <Section title="My appraisals" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
          !mine.length ? <Empty text="No appraisal cycle includes you yet." /> :
          mine.map((a, i) => <AppraisalRow key={a.id} a={a} last={i === mine.length - 1} />)}
      </View>

      {team.length > 0 && (
        <>
          <Section title={`${isHr ? 'Everyone' : 'My team'} · ${team.filter((a) => a.status === 'manager_review').length} to review`} />
          <View style={[ui.card, { paddingVertical: 4 }]}>
            {team.map((a, i) => <AppraisalRow key={a.id} a={a} who last={i === team.length - 1} />)}
          </View>
        </>
      )}

      {isHr && <Cycles rows={rows} />}
    </Screen>
  );
}

// 360° requests waiting for me: answer inline.
function PeerRequests() {
  const q = useMyPeerRequests();
  if (!q.data?.length) return null;
  return (
    <>
      <Section title={`Feedback asked of you · ${q.data.length}`} />
      {q.data.map((r) => <PeerAnswer key={r.id} r={r} />)}
    </>
  );
}

function PeerAnswer({ r }: { r: PeerRequest }) {
  const give = useGivePeer();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <Card>
      <H2>{r.about}</H2>
      <Body muted style={{ fontSize: 13 }}>{r.cycle} · they see your words without your name; their manager sees your name.</Body>
      <Field label="Your feedback" value={text} onChangeText={setText} multiline maxLength={1500} placeholder="What they do well, what would help" />
      <ErrorText>{error}</ErrorText>
      <Button label="Send feedback" loading={give.isPending} onPress={() => {
        setError(null);
        if (!text.trim()) return setError('Please write your feedback.');
        give.mutate({ id: r.id, text: text.trim() }, { onError: (e) => setError(errorMessage(e)) });
      }} />
    </Card>
  );
}

function AppraisalRow({ a, who, last }: { a: Appraisal; who?: boolean; last?: boolean }) {
  const s = APPRAISAL_STATUS[a.status];
  return (
    <Row onPress={() => router.push(`/appraisal/${a.id}`)} style={last ? { borderBottomWidth: 0 } : undefined}>
      <View style={{ flex: 1 }}>
        <Text style={st.name}>{who ? a.employee?.full_name : a.cycle?.name}</Text>
        <Text style={st.sub}>{who ? a.cycle?.name : `${dateLabel(a.cycle?.period_start ?? '')} – ${dateLabel(a.cycle?.period_end ?? '')}`}</Text>
      </View>
      <Chip label={s.label} tint={s.tint} />
    </Row>
  );
}

function Cycles({ rows }: { rows: Appraisal[] }) {
  const cycles = useCycles();
  const close = useCloseCycle();
  const [error, setError] = useState<string | null>(null);

  function onClose(id: string, name: string) {
    Alert.alert(`Close ${name}?`, 'Nobody can write or change reviews after this.', [
      { text: 'Keep open', style: 'cancel' },
      { text: 'Close cycle', style: 'destructive', onPress: () => close.mutate(id, { onError: (e) => setError(errorMessage(e)) }) },
    ]);
  }

  return (
    <>
      <Section title="Cycles (HR)" />
      <ErrorText>{error}</ErrorText>
      {(cycles.data ?? []).map((c) => {
        const inCycle = rows.filter((a) => a.cycle_id === c.id);
        const done = inCycle.filter((a) => a.status === 'reviewed' || a.rating != null).length;
        return (
          <Card key={c.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <H2>{c.name}</H2>
              <Chip label={c.status === 'open' ? 'Open' : 'Closed'} tint={c.status === 'open' ? 'success' : 'neutral'} />
            </View>
            <Body muted>{dateLabel(c.period_start)} – {dateLabel(c.period_end)} · rating 1–{c.scale_max}</Body>
            <Body muted>{done} of {inCycle.length} reviewed</Body>
            <Pressable onPress={() => router.push({ pathname: '/calibration', params: { cycle: c.id } })} accessibilityRole="button" hitSlop={8}
              style={{ marginTop: 8 }}>
              <Text style={{ fontFamily: fonts.strong, fontSize: 13, color: colors.link }}>Calibration view</Text>
            </Pressable>
            {c.status === 'open' && (
              <View style={{ marginTop: 10 }}>
                <Button label="Close cycle" variant="secondary" onPress={() => onClose(c.id, c.name)} loading={close.isPending} />
              </View>
            )}
          </Card>
        );
      })}
      <NewCycle />
    </>
  );
}

function NewCycle() {
  const create = useCreateCycle();
  const people = useActiveEmployees();
  const today = todayIst();
  const [name, setName] = useState('');
  const [start, setStart] = useState(addDays(today, -180));
  const [end, setEnd] = useState(today);
  const [scale, setScale] = useState<'3' | '4' | '5' | '10'>('5');
  const [everyone, setEveryone] = useState(true);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (!name.trim()) return setError('Please name the cycle.');
    if (!everyone && !picked.size) return setError('Please choose at least one person.');
    try {
      await create.mutateAsync({ name: name.trim(), start, end, scale: Number(scale), participants: everyone ? null : [...picked] });
      setName('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Card style={{ marginTop: space.sm }}>
      <H2>New appraisal cycle</H2>
      <Field label="Name" value={name} onChangeText={setName} maxLength={60} placeholder="H2 2026 review" />
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <DateField label="Period from" value={start} onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} />
        <DateField label="to" value={end} minimumDate={start} onChange={setEnd} />
      </View>
      <Label>Rating scale (1 to …)</Label>
      <Segmented value={scale} onChange={setScale} options={[
        { value: '3', label: '3' }, { value: '4', label: '4' }, { value: '5', label: '5' }, { value: '10', label: '10' },
      ]} />
      <Label>Participants</Label>
      <Segmented value={everyone ? 'all' : 'pick'} onChange={(v) => setEveryone(v === 'all')}
        options={[{ value: 'all', label: 'Everyone' }, { value: 'pick', label: 'Choose people' }]} />
      {!everyone && (people.isLoading ? <Loading /> : (people.data ?? []).map((p) => {
        const on = picked.has(p.id);
        const Box = on ? SquareCheck : Square;
        return (
          <Pressable key={p.id} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={st.pick}
            onPress={() => setPicked((s) => { const n = new Set(s); if (n.has(p.id)) n.delete(p.id); else n.add(p.id); return n; })}>
            <Box color={colors.navy} size={20} strokeWidth={2} />
            <Text style={st.name}>{p.full_name}</Text>
            <Text style={st.sub}>{p.department ?? ''}</Text>
          </Pressable>
        );
      }))}
      <ErrorText>{error}</ErrorText>
      <Button label="Create cycle" onPress={submit} loading={create.isPending} />
      <Body muted style={{ fontSize: 12, marginTop: 8 }}>Everyone in the cycle is asked to write a self-review.</Body>
    </Card>
  );
}

const st = StyleSheet.create({
  name: { fontFamily: fonts.subheading, fontSize: 14, color: colors.graphite },
  sub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  pick: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8 },
});
