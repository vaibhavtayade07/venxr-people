import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, Chip, Empty, ErrorText, Field, H2, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { dateLabel } from '../lib/format';
import {
  useAgreeGoal, useDropGoal, useEmployee, useGoalProgress, useGoals, useGoalUpdates, useProposeGoal, useReports,
} from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Goal } from '../lib/types';
import { colors, fonts, radius, space, tints } from '../theme';

// M9 goals (0010). ?employee=<id> opens a report's goals; the server checks the manager line on every action.
export default function Goals() {
  const me = useMe();
  const params = useLocalSearchParams<{ employee?: string }>();
  const who = params.employee ?? me.id;
  const mine = who === me.id;
  const person = useEmployee(mine ? null : who);
  const q = useGoals(who);
  const reports = useReports(me.id);
  const rows = q.data ?? [];
  const used = rows.reduce((s, g) => s + g.weight, 0);
  const agreed = rows.filter((g) => g.status === 'agreed');
  const score = agreed.reduce((s, g) => s + (g.weight * g.progress_pct) / 100, 0);
  const agreedWeight = agreed.reduce((s, g) => s + g.weight, 0);

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch}>
      <Stack.Screen options={{ title: mine ? 'My goals' : `${person.data?.full_name.split(' ')[0] ?? ''}'s goals` }} />

      {mine && !!reports.data?.length && (
        <View style={st.team}>
          <Text style={st.teamLabel}>My team:</Text>
          {reports.data.map((r) => (
            <Pressable key={r.id} onPress={() => router.push({ pathname: '/goals', params: { employee: r.id } })} accessibilityRole="button"
              style={st.teamChip}>
              <Text style={st.teamChipText}>{r.full_name.split(' ')[0]}</Text>
            </Pressable>
          ))}
        </View>
      )}

      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
          <Body muted>Weight used</Body><Body style={{ fontFamily: fonts.strong }}>{used} / 100</Body>
        </View>
        <Bar pct={used} color={used > 100 ? tints.danger.fg : colors.navy} />
        {agreedWeight > 0 && (
          <Body muted style={{ fontSize: 13, marginTop: 8 }}>
            Weighted progress on agreed goals: {Math.round((score / agreedWeight) * 100)}%
          </Body>
        )}
      </Card>

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> :
        !rows.length ? <Empty text={mine ? 'No goals yet. Propose one below; your manager agrees it.' : 'No goals yet. Propose one below.'} /> :
        rows.map((g) => <GoalCard key={g.id} g={g} meId={me.id} />)}

      <NewGoal employeeId={who} left={100 - used} mine={mine} />
    </Screen>
  );
}

function Bar({ pct, color }: { pct: number; color: string }) {
  return (
    <View style={st.bar}>
      <View style={{ width: `${Math.min(100, pct)}%`, backgroundColor: color, height: '100%' }} />
    </View>
  );
}

function GoalCard({ g, meId }: { g: Goal; meId: string }) {
  const agree = useAgreeGoal();
  const drop = useDropGoal();
  const progress = useGoalProgress();
  const updates = useGoalUpdates(g.id);
  const [editing, setEditing] = useState(false);
  const [pct, setPct] = useState(String(g.progress_pct));
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const isOwner = g.employee_id === meId;

  async function run(p: Promise<unknown>) {
    setError(null);
    try { await p; } catch (e) { setError(errorMessage(e)); }
  }
  async function save() {
    const n = Number(pct);
    if (!Number.isInteger(n) || n < 0 || n > 100) return setError('Progress must be a whole number from 0 to 100.');
    await run(progress.mutateAsync({ id: g.id, pct: n, note: note.trim() }));
    setEditing(false);
    setNote('');
  }
  function onDrop() {
    Alert.alert(`Drop "${g.title}"?`, 'It no longer counts towards the 100.', [
      { text: 'Keep', style: 'cancel' },
      { text: 'Drop', style: 'destructive', onPress: () => run(drop.mutateAsync(g.id)) },
    ]);
  }

  return (
    <View style={st.card}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Text style={st.title}>{g.title}</Text>
          {g.description ? <Body muted style={{ fontSize: 13 }}>{g.description}</Body> : null}
        </View>
        <Chip label={`${g.weight}%`} tint="leave" />
      </View>
      {g.status === 'proposed' ? (
        <Chip label={g.created_by === meId ? 'Waiting for the other side to agree' : 'Proposed to you'} tint="warning" />
      ) : (
        <>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <Body muted style={{ fontSize: 13 }}>Progress</Body>
            <Body style={{ fontFamily: fonts.strong, fontSize: 13 }}>{g.progress_pct}%</Body>
          </View>
          <Bar pct={g.progress_pct} color={colors.emerald} />
          {updates.data?.[0] && (
            <Body muted style={{ fontSize: 12 }}>
              Last update {dateLabel(updates.data[0].created_at.slice(0, 10))}{updates.data[0].note ? `: ${updates.data[0].note}` : ''}
            </Body>
          )}
        </>
      )}
      {editing && (
        <>
          <Field label="Progress (%)" value={pct} onChangeText={(v) => setPct(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={3} />
          <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={200} placeholder="What moved" />
        </>
      )}
      <ErrorText>{error}</ErrorText>
      <View style={st.actions}>
        <Pressable onPress={onDrop} accessibilityRole="button" hitSlop={8}><Text style={[st.link, { color: tints.danger.fg }]}>Drop</Text></Pressable>
        <View style={{ flex: 1 }} />
        {g.status === 'proposed' && g.created_by !== meId && (
          <View style={{ minWidth: 120 }}><Button label="Agree" onPress={() => run(agree.mutateAsync(g.id))} loading={agree.isPending} /></View>
        )}
        {g.status === 'agreed' && isOwner && (
          <View style={{ minWidth: 150 }}>
            <Button label={editing ? 'Save progress' : 'Update progress'} variant={editing ? 'primary' : 'secondary'}
              onPress={() => (editing ? save() : setEditing(true))} loading={progress.isPending} />
          </View>
        )}
      </View>
    </View>
  );
}

function NewGoal({ employeeId, left, mine }: { employeeId: string; left: number; mine: boolean }) {
  const propose = useProposeGoal();
  const [title, setTitle] = useState('');
  const [weight, setWeight] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    const w = Number(weight);
    if (!title.trim()) return setError('Please add a goal title.');
    if (!Number.isInteger(w) || w < 1 || w > left) return setError(`Weight must be 1 to ${left}.`);
    try {
      await propose.mutateAsync({ employeeId, title: title.trim(), weight: w, description: description.trim() });
      setTitle(''); setWeight(''); setDescription('');
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  if (left <= 0) return <Body muted style={{ marginTop: space.sm }}>Weights add up to 100. Drop a goal to add another.</Body>;
  return (
    <Card style={{ marginTop: space.sm }}>
      <H2>Propose a goal</H2>
      <Field label="Goal / KRA" value={title} onChangeText={setTitle} maxLength={120} placeholder="Launch the Q1 media plan" />
      <Field label={`Weight (up to ${left})`} value={weight} onChangeText={(v) => setWeight(v.replace(/[^0-9]/g, ''))} keyboardType="number-pad" maxLength={3} />
      <Field label="How it's measured (optional)" value={description} onChangeText={setDescription} multiline maxLength={300} />
      <ErrorText>{error}</ErrorText>
      <Button label="Propose goal" onPress={submit} loading={propose.isPending} />
      <Body muted style={{ fontSize: 12, marginTop: 8 }}>{mine ? 'Your manager agrees it before it counts.' : 'They agree it before it counts.'}</Body>
    </Card>
  );
}

const st = StyleSheet.create({
  team: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginBottom: 12 },
  teamLabel: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  teamChip: { backgroundColor: colors.lavender, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
  teamChipText: { fontFamily: fonts.strong, fontSize: 13, color: colors.navy },
  bar: { height: 8, borderRadius: radius.pill, backgroundColor: colors.divider, overflow: 'hidden', marginTop: 6 },
  card: { backgroundColor: colors.white, borderRadius: radius.card, padding: space.sm, marginTop: 12, gap: 8 },
  title: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  link: { fontFamily: fonts.strong, fontSize: 13 },
});
