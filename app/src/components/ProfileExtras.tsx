import { router } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { useMe } from '../lib/auth';
import { addDays, initials, isoDow, todayIst } from '../lib/format';
import {
  useAttendanceRange, useBalances, useBirthdaysToday, useEmployee, usePendingApprovals, usePendingRegularisations, useReports,
  useTeamAttendance, useTeamUpcoming, useWfhBalance,
} from '../lib/queries';
import { colors, fonts, radius, tints } from '../theme';
import { Body, Chip, Row, Section, StatusChip, s as ui } from './ui';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const hm = (mins: number) => `${Math.floor(mins / 60)}:${String(Math.round(mins % 60)).padStart(2, '0')}`;

function Stat({ n, label, tint }: { n: string; label: string; tint: keyof typeof tints }) {
  return (
    <View style={[st.stat, { backgroundColor: tints[tint].bg }]} accessible accessibilityLabel={`${label}: ${n}`}>
      <Text style={[st.statN, { color: tints[tint].fg }]}>{n}</Text>
      <Text style={[st.statL, { color: tints[tint].fg }]}>{label}</Text>
    </View>
  );
}

// Design "This month": days in office, WFH days, average hours on days with a real check-out.
export function MonthStats({ employeeId }: { employeeId: string }) {
  const today = todayIst();
  const rows = useAttendanceRange(`${today.slice(0, 7)}-01`, today, employeeId).data ?? [];
  // A day can have many sessions (0027): count days, and average a day's summed time.
  const days = new Map<string, typeof rows>();
  for (const a of rows) days.set(a.work_date, [...(days.get(a.work_date) ?? []), a]);
  const dayList = [...days.values()];
  const closed = dayList.filter((d) => d.every((a) => a.check_out_at && !a.auto_closed));
  const avg = closed.length
    ? closed.reduce((s, d) => s + d.reduce((m, a) => m + (new Date(a.check_out_at!).getTime() - new Date(a.check_in_at).getTime()) / 60000, 0), 0) / closed.length
    : 0;
  return (
    <>
      <Section title="This month" />
      <View style={st.stats}>
        <Stat n={String(dayList.filter((d) => d.some((a) => a.mode === 'office')).length)} label="Days in office" tint="success" />
        <Stat n={String(dayList.filter((d) => d.some((a) => a.mode === 'wfh')).length)} label="WFH days" tint="info" />
        <Stat n={closed.length ? hm(avg) : '–'} label="Avg hrs / day" tint="leave" />
      </View>
    </>
  );
}

// Own profile only: menstrual WFH is private, so this is never shown for someone else.
export function LeaveSummary() {
  const balances = useBalances();
  const wfh = useWfhBalance().data;
  const regular = balances.data?.buckets.find((b) => b.key === 'regular');
  return (
    <>
      <Section title="Leave & WFH summary" />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        <View style={st.tr}>
          <Text style={[st.th, { flex: 1 }]}>Category</Text><Text style={st.th}>Entitlement</Text><Text style={[st.th, st.left]}>Left</Text>
        </View>
        {(balances.data?.buckets ?? []).map((b) => (
          <View key={b.key} style={st.tr}>
            <Text style={[st.td, { flex: 1 }]}>{b.name}</Text>
            <Text style={st.tdMuted}>{fmt(b.quota)} / year</Text>
            <Text style={[st.td, st.left]}>{fmt(b.available)}</Text>
          </View>
        ))}
        {wfh && (
          <View style={st.tr}>
            <Text style={[st.td, { flex: 1 }]}>WFH</Text>
            <Text style={st.tdMuted}>{wfh.wfh_limit} / month</Text>
            <Text style={[st.td, st.left]}>{fmt(Math.max(0, wfh.wfh_limit - Number(wfh.wfh_used)))}</Text>
          </View>
        )}
        {wfh?.menstrual_limit != null && (
          <View style={st.tr}>
            <Text style={[st.td, { flex: 1 }]}>Menstrual WFH</Text>
            <Text style={st.tdMuted}>{wfh.menstrual_limit} / month</Text>
            <Text style={[st.td, st.left]}>{fmt(Math.max(0, wfh.menstrual_limit - Number(wfh.menstrual_used ?? 0)))}</Text>
          </View>
        )}
        <Body muted style={{ fontSize: 12, paddingVertical: 10 }}>
          WFH days reset on the 1st and don't carry over.
          {regular && balances.data!.buckets.some((b) => b.isPrivate) ? ` Mental health leave doesn't count against your ${fmt(regular.quota)}.` : ''}
        </Body>
      </View>
    </>
  );
}

// Manager block (design page 09): team numbers, reporting line, direct reports with today's status.
export function ManagerSummary() {
  const me = useMe();
  const today = todayIst();
  const reports = useReports(me.id).data ?? [];
  const team = useTeamAttendance(today).data ?? [];
  const upcoming = useTeamUpcoming().data ?? [];
  const toApprove = (usePendingApprovals().data?.length ?? 0) + (usePendingRegularisations().data?.length ?? 0);
  const boss = useEmployee(me.manager_id).data;
  const bdays = useBirthdaysToday().data ?? [];
  if (!reports.length) return null;

  const mon = addDays(today, 1 - isoDow(today));
  const fri = addDays(mon, 4);
  const offThisWeek = new Set(upcoming.filter((r) => r.kind === 'leave' && r.status === 'approved' && r.start_date <= fri && r.end_date >= mon)
    .map((r) => r.employee_id)).size;
  const expected = team.filter((p) => p.status !== 'on_leave');
  const present = expected.filter((p) => p.status !== 'absent');
  const pct = expected.length ? Math.round((present.length / expected.length) * 100) : 0;

  return (
    <>
      <Section title={`Manages ${reports.length} ${reports.length === 1 ? 'person' : 'people'}`} />
      <View style={st.stats}>
        <Stat n={`${pct}%`} label="Checked in today" tint="success" />
        <Stat n={String(toApprove)} label="To approve" tint="warning" />
        <Stat n={String(offThisWeek)} label="Off this week" tint="leave" />
      </View>

      <Section title="Reporting line" />
      <View style={[ui.card, { gap: 10 }]}>
        {boss && (
          <Row onPress={() => router.push(`/profile/${boss.id}`)} style={st.line}>
            <Avatar name={boss.full_name} />
            <View style={{ flex: 1 }}>
              <Text style={st.eyebrow}>YOUR MANAGER</Text>
              <Text style={st.name}>{boss.full_name}</Text>
            </View>
          </Row>
        )}
        <View style={[st.line, st.you]}>
          <Avatar name={me.full_name} navy />
          <View style={{ flex: 1 }}>
            <Text style={[st.eyebrow, { color: colors.onNavyMuted }]}>YOU</Text>
            <Text style={[st.name, { color: colors.white }]}>{me.full_name}</Text>
          </View>
        </View>
        <View style={st.line}>
          <View style={{ flexDirection: 'row' }}>
            {reports.slice(0, 3).map((r, i) => <View key={r.id} style={{ marginLeft: i ? -10 : 0 }}><Avatar name={r.full_name} /></View>)}
            {reports.length > 3 && <View style={{ marginLeft: -10 }}><Avatar name={`+${reports.length - 3}`} raw /></View>}
          </View>
          <View style={{ flex: 1 }}>
            <Text style={st.eyebrow}>YOUR TEAM</Text>
            <Text style={st.name}>{reports.length} direct report{reports.length === 1 ? '' : 's'}</Text>
          </View>
        </View>
      </View>

      <Section title="My team" action="Attendance" onAction={() => router.push('/team/attendance')} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {reports.map((r, i) => {
          const t = team.find((p) => p.employee_id === r.id);
          const bday = bdays.some((b) => b.id === r.id);
          return (
            <Row key={r.id} onPress={() => router.push(`/profile/${r.id}`)} style={i === reports.length - 1 ? { borderBottomWidth: 0 } : undefined}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, flex: 1 }}>
                <Avatar name={r.full_name} />
                <View style={{ flex: 1 }}>
                  <Text style={st.name}>{r.full_name}</Text>
                  <Text style={st.sub}>{r.designation ?? r.department ?? ''}</Text>
                </View>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 4 }}>
                {t && <StatusChip status={t.status} />}
                {bday && <Chip label="Birthday" tint="rose" />}
              </View>
            </Row>
          );
        })}
      </View>
    </>
  );
}

function Avatar({ name, navy, raw }: { name: string; navy?: boolean; raw?: boolean }) {
  return (
    <View style={[st.avatar, navy && { backgroundColor: colors.periwinkle }]}>
      <Text style={st.avatarText}>{raw ? name : initials(name)}</Text>
    </View>
  );
}

const st = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8 },
  stat: { flex: 1, borderRadius: radius.tile, paddingVertical: 14, alignItems: 'center', gap: 2 },
  statN: { fontFamily: fonts.display, fontSize: 24 },
  statL: { fontFamily: fonts.body, fontSize: 11, textAlign: 'center' },
  tr: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.divider },
  th: { fontFamily: fonts.strong, fontSize: 12, color: colors.muted },
  td: { fontFamily: fonts.strong, fontSize: 14, color: colors.navy },
  tdMuted: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  left: { width: 40, textAlign: 'right' },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, borderBottomWidth: 0, paddingVertical: 4 },
  you: { backgroundColor: colors.navy, borderRadius: 16, padding: 12 },
  eyebrow: { fontFamily: fonts.strong, fontSize: 10, letterSpacing: 1, color: colors.muted },
  name: { fontFamily: fonts.strong, fontSize: 14, color: colors.graphite },
  sub: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.white },
  avatarText: { fontFamily: fonts.heading, fontSize: 13, color: colors.navy },
});
