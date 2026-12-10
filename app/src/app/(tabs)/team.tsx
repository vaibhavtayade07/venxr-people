import { router } from 'expo-router';
import { Download } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { RequestRow } from '../../components/RequestRow';
import { Empty, ErrorText, Hero, HeroButton, Loading, Screen, Section, StatusChip, s as ui } from '../../components/ui';
import { dateLabel, initials, longDateLabel, rangeLabel, timeIst, todayIst } from '../../lib/format';
import { usePendingApprovals, useTeamAttendance, useTeamUpcoming } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, tints } from '../../theme';

export default function Team() {
  const approvals = usePendingApprovals();
  const today = useTeamAttendance(todayIst());
  const upcoming = useTeamUpcoming();

  const refresh = () => { approvals.refetch(); today.refetch(); upcoming.refetch(); };
  const upcomingDecided = (upcoming.data ?? []).filter((r) => r.status === 'approved');
  const people = today.data ?? [];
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
      refreshing={approvals.isRefetching || today.isRefetching}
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

      <Section title={`Approvals${approvals.data?.length ? ` · ${approvals.data.length}` : ''}`} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {approvals.isLoading ? <Loading /> : approvals.error ? <ErrorText>{errorMessage(approvals.error)}</ErrorText> :
          !approvals.data?.length ? <Empty text="Nothing waiting for you." /> :
          approvals.data.map((r, i) => <RequestRow key={r.id} r={r} who={r.employee?.full_name} last={i === approvals.data!.length - 1} />)}
      </View>

      <Section title="Everyone" action="By day & CSV" onAction={() => router.push('/team/attendance')} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {today.isLoading ? <Loading /> : today.error ? <ErrorText>{errorMessage(today.error)}</ErrorText> :
          !people.length ? <Empty text="No one reports to you yet." /> :
          people.map((p, i) => (
            <Pressable key={p.employee_id} onPress={() => router.push(`/profile/${p.employee_id}`)} accessibilityRole="button"
              style={({ pressed }) => pressed && { opacity: 0.6 }}>
              <View style={[st.person, i === people.length - 1 && { borderBottomWidth: 0 }]}>
                <View style={st.avatar}><Text style={st.avatarText}>{initials(p.full_name)}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={st.name}>{p.full_name}</Text>
                  <Text style={st.sub}>
                    {p.check_in_at ? `In ${timeIst(p.check_in_at)}${p.check_out_at ? ` · out ${timeIst(p.check_out_at)}` : ''}` : p.department ?? ''}
                  </Text>
                </View>
                <StatusChip status={p.status} />
              </View>
            </Pressable>
          ))}
      </View>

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

const st = StyleSheet.create({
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
