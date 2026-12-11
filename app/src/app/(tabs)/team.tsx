import { router } from 'expo-router';
import { Download } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { HomeCalendar } from '../../components/HomeCalendar';
import { Button, Chip, Empty, ErrorText, Hero, HeroButton, Loading, Screen, Section, StatusChip, s as ui } from '../../components/ui';
import { dateLabel, longDateLabel, rangeLabel, timeIst, todayIst } from '../../lib/format';
import { useNudge, useTeamAttendance, useTeamAttention, useTeamUpcoming } from '../../lib/queries';
import type { AttentionRow } from '../../lib/types';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, tints } from '../../theme';
import { Avatar } from '../../components/Avatar';

export default function Team() {
  const today = useTeamAttendance(todayIst());
  const upcoming = useTeamUpcoming();

  const attention = useTeamAttention();
  const refresh = () => { today.refetch(); upcoming.refetch(); attention.refetch(); };
  const upcomingDecided = (upcoming.data ?? []).filter((r) => r.status === 'approved');
  const people = today.data ?? [];
  const lateOf = (id: string) => attention.data?.find((a) => a.employee_id === id && a.kind === 'late')?.late_minutes ?? 0;
  const count = (s: string[], mode?: 'office' | 'wfh') =>
    people.filter((p) => s.includes(p.status) || (mode && p.status === 'checked_out' && p.mode === mode)).length;
  const stats = [
    { n: count(['in_office'], 'office'), label: 'In office', tint: 'success' as const },
    { n: count(['wfh'], 'wfh'), label: 'WFH', tint: 'info' as const },
    { n: count(['on_leave']), label: 'On leave', tint: 'leave' as const },
    { n: count(['absent']), label: 'Not in yet', tint: 'neutral' as const },
  ];

  return (
    <Screen
      hero={
        <Hero title="Team today" eyebrow={`${people.length} ${people.length === 1 ? 'person' : 'people'} · ${longDateLabel(todayIst())}`}
          right={<HeroButton icon={Download} label="Attendance by day and CSV" onPress={() => router.push('/team/attendance')} />} />
      }
      refreshing={today.isRefetching}
      onRefresh={refresh}
    >
      <View style={st.stats}>
        {stats.map((x) => (
          <View key={x.label} style={[st.stat, { backgroundColor: tints[x.tint].bg }]} accessible accessibilityLabel={`${x.label}: ${x.n}`}>
            <Text style={[st.statN, { color: tints[x.tint].fg }]}>{x.n}</Text>
            <Text style={[st.statL, { color: tints[x.tint].fg }]}>{x.label}</Text>
          </View>
        ))}
      </View>

      <NeedsAttention rows={attention.data ?? []} />

      <Section title="Everyone" action="By day & CSV" onAction={() => router.push('/team/attendance')} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {today.isLoading ? <Loading /> : today.error ? <ErrorText>{errorMessage(today.error)}</ErrorText> :
          !people.length ? <Empty text="No one reports to you yet." /> :
          people.map((p, i) => (
            <Pressable key={p.employee_id} onPress={() => router.push(`/profile/${p.employee_id}`)} accessibilityRole="button"
              style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <View style={[st.person, i === people.length - 1 && { borderBottomWidth: 0 }]}>
                <Avatar id={p.employee_id} name={p.full_name} style={st.avatar} textStyle={st.avatarText} />
                <View style={{ flex: 1 }}>
                  <Text style={st.name}>{p.full_name}</Text>
                  <Text style={st.sub}>
                    {p.check_in_at ? `In ${timeIst(p.check_in_at)}${p.check_out_at ? ` · out ${timeIst(p.check_out_at)}` : ''}` : p.department ?? ''}
                    {lateOf(p.employee_id) ? <Text style={{ color: tints.warning.fg }}> · {lateOf(p.employee_id)} min late</Text> : null}
                  </Text>
                </View>
                <StatusChip status={p.status} />
              </View>
            </Pressable>
          ))}
      </View>

      <HomeCalendar team />

      <Section title="Upcoming leave & WFH" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {upcoming.isLoading ? <Loading /> : upcoming.error ? <ErrorText>{errorMessage(upcoming.error)}</ErrorText> :
          !upcomingDecided.length ? <Empty text="No approved leave or WFH coming up." /> :
          upcomingDecided.map((r, i) => (
            <Pressable key={r.id} onPress={() => router.push(`/request/${r.id}`)} accessibilityRole="button">
              <View style={[st.person, i === upcomingDecided.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={st.name}>{r.employee?.full_name}</Text>
                  <Text style={st.sub}>{r.kind === 'wfh' ? 'WFH' : `${r.leave_type?.name} leave`}</Text>
                </View>
                <Text style={st.sub}>{r.start_date === r.end_date ? dateLabel(r.start_date) : rangeLabel(r.start_date, r.end_date)}</Text>
              </View>
            </Pressable>
          ))}
      </View>
    </Screen>
  );
}

const KIND = {
  missed_check_in: { chip: 'Missed check-in', tint: 'danger' },
  missed_check_out: { chip: 'Missed check-out', tint: 'warning' },
  late: { chip: 'Late arrival', tint: 'warning' },
} as const;

function attentionLine(a: AttentionRow): string {
  if (a.kind === 'missed_check_in') return 'No check-in yet today';
  if (a.kind === 'missed_check_out') return `${dateLabel(a.work_date)} · in ${a.check_in_at ? timeIst(a.check_in_at) : '–'}, no out`;
  return `In ${a.check_in_at ? timeIst(a.check_in_at) : '–'} · ${a.late_minutes} min late`;
}

// Design "Needs attention": missed check-ins, missed check-outs and late arrivals, with reminders.
// nudge() checks the chain and sends at most one reminder per person, kind and day.
function NeedsAttention({ rows }: { rows: AttentionRow[] }) {
  const nudge = useNudge();
  const [sent, setSent] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  if (!rows.length) return null;
  const key = (a: AttentionRow) => `${a.employee_id}:${a.kind}`;
  const send = async (list: AttentionRow[]) => {
    setError(null);
    try {
      for (const a of list) await nudge.mutateAsync({ employeeId: a.employee_id, kind: a.kind });
      setSent((s) => new Set([...s, ...list.map(key)]));
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const open = rows.filter((a) => !sent.has(key(a)));
  return (
    <>
      <Section title={`Needs attention · ${rows.length}`} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {rows.map((a, i) => (
          <View key={key(a) + a.work_date} style={[st.person, i === rows.length - 1 && { borderBottomWidth: 0 }]}>
            <Avatar id={a.employee_id} name={a.full_name} style={st.avatar} textStyle={st.avatarText} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={st.name}>{a.full_name}</Text>
              <Text style={st.sub}>{attentionLine(a)}</Text>
              <View style={{ flexDirection: 'row' }}><Chip label={KIND[a.kind].chip} tint={KIND[a.kind].tint} /></View>
            </View>
            <Pressable onPress={() => send([a])} disabled={sent.has(key(a)) || nudge.isPending} accessibilityRole="button"
              accessibilityLabel={`Remind ${a.full_name}`} hitSlop={8}>
              <Text style={[st.nudge, sent.has(key(a)) && { color: colors.muted }]}>{sent.has(key(a)) ? 'Sent' : 'Nudge'}</Text>
            </Pressable>
          </View>
        ))}
        <ErrorText>{error}</ErrorText>
        {open.length > 1 && (
          <View style={{ paddingVertical: 10 }}>
            <Button label={`Nudge all (${open.length})`} variant="secondary" onPress={() => send(open)} loading={nudge.isPending} />
          </View>
        )}
      </View>
    </>
  );
}

const st = StyleSheet.create({
  nudge: { fontFamily: fonts.strong, fontSize: 13, color: colors.link },
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, borderRadius: radius.tile, paddingVertical: 12, alignItems: 'center' },
  statN: { fontFamily: fonts.display, fontSize: 24 },
  statL: { fontFamily: fonts.body, fontSize: 11 },
  person: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.divider },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.heading, fontSize: 14, color: colors.navy },
  name: { fontFamily: fonts.subheading, fontSize: 14, color: colors.graphite },
  sub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
});
