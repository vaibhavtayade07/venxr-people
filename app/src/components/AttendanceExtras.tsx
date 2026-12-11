import { router } from 'expo-router';
import { AlertTriangle, Cake, ChevronRight } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { addDays, dateLabel, isoDow, todayIst } from '../lib/format';
import { useAttendanceRange, useBirthdaysToday, useHolidays, useMyRegularisations, useMyRequests } from '../lib/queries';
import type { Attendance, Request } from '../lib/types';
import { colors, fonts, radius, tints } from '../theme';
import { Mark } from './ui';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

const onLeave = (reqs: Request[] | undefined, day: string) =>
  (reqs ?? []).some((r) => r.kind === 'leave' && r.status === 'approved' && r.start_date <= day && r.end_date >= day);

// Attendance for the last ~6 weeks; one query feeds the week strip, the streak and the missed check-out banner.
export function useRecentAttendance() {
  const today = todayIst();
  return useAttendanceRange(addDays(today, -45), today);
}

function dotFor(a: Attendance | undefined, leave: boolean, holiday: boolean): string | null {
  if (a?.auto_closed && !a.regularised) return colors.amber;
  if (a) return a.mode === 'wfh' ? colors.sky : colors.emerald;
  if (leave) return tints.leave.fg;
  if (holiday) return colors.grey;
  return null;
}

// Design: Mon–Fri of this week with a dot per day (office / WFH / missed check-out / leave).
export function WeekStrip({ rows }: { rows: Attendance[] }) {
  const today = todayIst();
  const monday = addDays(today, 1 - isoDow(today));
  const reqs = useMyRequests();
  const holidays = useHolidays();
  return (
    <View>
      <View style={st.week}>
        {DAYS.map((label, i) => {
          const day = addDays(monday, i);
          const isToday = day === today;
          const future = day > today;
          const a = rows.filter((r) => r.work_date === day).pop(); // latest session: only it can be a missed check-out
          const dot = dotFor(a, onLeave(reqs.data, day), Boolean(holidays.data?.some((h) => h.day === day)));
          return (
            <View key={day} style={[st.day, isToday && st.dayToday, future && st.dayFuture]}
              accessible accessibilityLabel={`${label}: ${a ? (a.mode === 'wfh' ? 'WFH' : 'office') : future ? 'upcoming' : 'no check-in'}`}>
              <Text style={[st.dayText, isToday && { color: colors.white, fontFamily: fonts.strong }]}>{label}</Text>
              <View style={[st.dot, dot ? { backgroundColor: dot } : st.dotEmpty]} />
            </View>
          );
        })}
      </View>
      <View style={st.legend}>
        <Legend color={colors.emerald} label="Office" />
        <Legend color={colors.sky} label="WFH" />
        <Legend color={colors.amber} label="Missed check-out" />
      </View>
    </View>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <View style={st.legendItem}>
      <View style={[st.legendDot, { backgroundColor: color }]} />
      <Text style={st.legendText}>{label}</Text>
    </View>
  );
}

// On-time working days in a row, counting back from today (or yesterday if not checked in yet).
// Weekends, holidays and approved leave are skipped; a late or missing day ends the streak.
export function useStreak(rows: Attendance[]): number {
  const reqs = useMyRequests();
  const holidays = useHolidays();
  const today = todayIst();
  let day = rows.some((r) => r.work_date === today) ? today : addDays(today, -1);
  let n = 0;
  for (let i = 0; i < 45; i++, day = addDays(day, -1)) {
    if (isoDow(day) > 5 || holidays.data?.some((h) => h.day === day) || onLeave(reqs.data, day)) continue;
    const a = rows.find((r) => r.work_date === day); // first session (rows are in check-in order): only it can be late
    if (!a || a.late_minutes > 0) break;
    n++;
  }
  return n;
}

// Latest auto-closed day in the last 30 days that has no fix yet.
export function MissedCheckoutBanner({ rows }: { rows: Attendance[] }) {
  const regs = useMyRegularisations();
  const since = addDays(todayIst(), -30);
  const open = [...rows].reverse().find((a) => a.auto_closed && !a.regularised && a.work_date >= since
    && !regs.data?.some((g) => g.attendance_id === a.id && g.status === 'pending'));
  if (!open || regs.isLoading) return null;
  return (
    <Pressable onPress={() => router.push({ pathname: '/attendance/regularise', params: { date: open.work_date } })}
      accessibilityRole="button" style={({ pressed }) => [st.banner, { backgroundColor: tints.warning.bg }, pressed && { opacity: 0.7 }]}>
      <AlertTriangle color={tints.warning.fg} size={22} strokeWidth={2} />
      <Text style={[st.bannerText, { color: tints.warning.fg }]}>
        <Text style={{ fontFamily: fonts.strong }}>Missed check-out · {dateLabel(open.work_date)}.</Text> Add your out time so the day counts.
      </Text>
      <ChevronRight color={tints.warning.fg} size={18} strokeWidth={2.2} />
    </Pressable>
  );
}

export function BirthdayBanner() {
  const q = useBirthdaysToday();
  const people = q.data ?? [];
  if (!people.length) return null;
  const names = people.map((p) => p.full_name.split(' ')[0]).join(', ');
  return (
    <Pressable onPress={() => router.push(`/profile/${people[0].id}`)} accessibilityRole="button" style={st.bday}>
      <Mark size={110} color={colors.peach} opacity={0.25} style={{ position: 'absolute', right: -24, bottom: -30 }} />
      <View style={st.bdayIcon}><Cake color={colors.peach} size={22} strokeWidth={2} /></View>
      <View style={{ flex: 1 }}>
        <Text style={st.bdayTitle}>{names} {people.length === 1 ? 'has a' : 'have'} birthday today</Text>
        <Text style={st.bdaySub}>{people.length === 1 && people[0].department ? `${people[0].department} · ` : ''}say happy birthday</Text>
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  week: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 8, borderRadius: 14, backgroundColor: colors.bg },
  dayToday: { backgroundColor: colors.navy },
  dayFuture: { backgroundColor: 'transparent', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.periwinkle },
  dayText: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  dot: { width: 10, height: 10, borderRadius: 5 },
  dotEmpty: { borderWidth: 1.5, borderColor: colors.periwinkle },
  legend: { flexDirection: 'row', gap: 14, marginTop: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendDot: { width: 7, height: 7, borderRadius: 4 },
  legendText: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  banner: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, marginTop: 16 },
  bannerText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  bday: { marginTop: 16, backgroundColor: colors.navy, borderRadius: radius.card, padding: 16, flexDirection: 'row', alignItems: 'center', gap: 14, overflow: 'hidden' },
  bdayIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: 'rgba(255,255,255,0.12)', alignItems: 'center', justifyContent: 'center' },
  bdayTitle: { fontFamily: fonts.strong, fontSize: 14, color: colors.white },
  bdaySub: { fontFamily: fonts.body, fontSize: 12, color: colors.onNavyMuted },
});
