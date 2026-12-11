import { router } from 'expo-router';
import { Award, Bell, CalendarDays, Clock, Droplet, FileText, Flame, Laptop, MapPin, Receipt } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import {
  Body, Button, Chip, Empty, ErrorText, Hero, HeroButton, IconTile, Loading, Logo, Mark, Screen, Section, s as ui,
} from '../../components/ui';
import { useMe } from '../../lib/auth';
import { greeting, hmm, longDateLabel, minutesBetween, timeIst, todayIst } from '../../lib/format';
import { BirthdayBanner, MissedCheckoutBanner, useRecentAttendance, useStreak, WeekStrip } from '../../components/AttendanceExtras';
import { RequestRow } from '../../components/RequestRow';
import { HomeCalendar } from '../../components/HomeCalendar';
import { PipoButton } from '../../components/Pipo';
import { getFix, LocationError, openSettings } from '../../lib/geo';
import { startAutoCheckout, stopAutoCheckout } from '../../lib/autoCheckout';
import {
  useCheckIn, useCheckOut, useConsent, useHasReports, useMyMenstrualIds, useMyRequests, useNotifications, useOffices, useTeamAttendance,
  useTodayAttendance, useTodayWfh, useWfhBalance,
} from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, shadow, space, tints } from '../../theme';

const WORKDAY_MIN = 9 * 60; // ring target: 9:00 hrs

// Re-render every 30 s so the counter moves (PRD M1-4). Minutes come from the server's check_in_at.
function useTick(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

function Ring({ value, size, children }: { value: number; size: number; children: React.ReactNode }) {
  const r = 50;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size }}>
      <Svg width={size} height={size} viewBox="0 0 120 120">
        <Circle cx={60} cy={60} r={r} fill="none" stroke={colors.lavender} strokeWidth={12} />
        <Circle cx={60} cy={60} r={r} fill="none" stroke={colors.navy} strokeWidth={12} strokeLinecap="round"
          strokeDasharray={`${c * Math.min(1, Math.max(0, value))} ${c}`} transform="rotate(-90 60 60)" />
      </Svg>
      <View style={st.ringIn}>{children}</View>
    </View>
  );
}

export default function Home() {
  const me = useMe();
  const today = useTodayAttendance();
  const consent = useConsent();
  const wfh = useTodayWfh();
  const notes = useNotifications();
  const checkIn = useCheckIn();
  const checkOut = useCheckOut();
  const now = useTick(30000);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<{ text: string; settings?: boolean } | null>(null);

  const sessions = today.data; // today's sessions, oldest first (0027); undefined while loading or offline
  const att = sessions && (sessions[sessions.length - 1] ?? null); // the latest session
  const first = sessions?.[0];
  const recent = useRecentAttendance();
  const recentRows = recent.data ?? [];
  const streak = useStreak(recentRows);
  const unread = notes.data?.filter((n) => !n.read_at).length ?? 0;
  const busy = locating || checkIn.isPending || checkOut.isPending;

  // Auto check-out (M1.2) runs only while an office check-in is open; also restarts it after a reboot.
  const offices = useOffices();
  const office = att && !att.check_out_at && att.mode === 'office' ? offices.data?.find((o) => o.id === att.office_id) : undefined;
  useEffect(() => {
    // undefined = still loading or the fetch failed (e.g. offline): keep whatever is running.
    if (att === undefined || (att && !att.check_out_at && att.mode === 'office' && !office)) return;
    (office ? startAutoCheckout(office) : stopAutoCheckout()).catch(() => {});
  }, [att, office]);

  async function onCheckIn() {
    setError(null);
    if (!consent.data?.location || !consent.data.background) {
      router.push('/consent');
      return;
    }
    try {
      setLocating(true);
      const fix = await getFix();
      setLocating(false);
      await checkIn.mutateAsync(fix);
    } catch (e) {
      setLocating(false);
      setError({ text: e instanceof LocationError ? e.message : errorMessage(e), settings: e instanceof LocationError && e.canOpenSettings });
    }
  }

  function onCheckOut() {
    Alert.alert('Check out?', 'You can check in again later today.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Check out',
        onPress: async () => {
          setError(null);
          // Check-out is allowed anywhere; store coordinates when we can get them.
          setLocating(true);
          const fix = await getFix().catch(() => null);
          setLocating(false);
          checkOut.mutate(fix, { onError: (e) => setError({ text: errorMessage(e) }) });
        },
      },
    ]);
  }

  const refreshing = today.isRefetching || wfh.isRefetching;
  const onRefresh = () => { today.refetch(); wfh.refetch(); consent.refetch(); notes.refetch(); recent.refetch(); };
  const worked = (sessions ?? []).reduce((m, x) => m + minutesBetween(x.check_in_at, x.check_out_at, now), 0);

  const hero = (
    <Hero overlap>
      <View style={st.brandRow}>
        <View style={st.brand}>
          <Logo height={24} />
        </View>
        <HeroButton icon={Bell} label={`Notifications, ${unread} unread`} count={unread} onPress={() => router.push('/notifications')} />
      </View>
      <Text style={[ui.eyebrow, { marginTop: 26 }]}>{longDateLabel(todayIst())}</Text>
      <Text style={ui.h1} accessibilityRole="header">{greeting()}, {me.full_name.split(' ')[0]}</Text>
    </Hero>
  );

  return (
    <View style={{ flex: 1 }}>
    <Screen hero={hero} refreshing={refreshing} onRefresh={onRefresh}>
      <View style={st.attCard}>
        <View style={st.attHead}>
          <Text style={st.attTitle}>Today's attendance</Text>
          {att ? (
            <Chip
              label={att.check_out_at ? 'Checked out' : att.mode === 'wfh' ? 'WFH' : 'Checked in'}
              tint={att.check_out_at ? 'neutral' : att.mode === 'wfh' ? 'info' : 'success'}
              dot={att.check_out_at ? colors.grey : att.mode === 'wfh' ? colors.sky : colors.emerald}
            />
          ) : <Chip label="Not checked in" tint="neutral" />}
        </View>

        {today.isLoading ? <Loading /> : today.error ? (
          <>
            <ErrorText>{errorMessage(today.error)}</ErrorText>
            <Button label="Retry" variant="secondary" onPress={() => today.refetch()} />
          </>
        ) : (
          <>
            <View style={st.attBody}>
              <Ring value={worked / WORKDAY_MIN} size={112}>
                <Text style={st.ringN} accessibilityLabel={`Worked ${hmm(worked)} hours`}>{hmm(worked)}</Text>
                <Text style={st.ringL}>of 9:00 hrs</Text>
              </Ring>
              <View style={st.facts}>
                {att && first ? (
                  <>
                    <Fact icon={Clock}>
                      In at {timeIst(first.check_in_at)} · {first.late_minutes > 0 ? `${first.late_minutes} min late` : 'on time'}
                      {att.check_out_at ? ` · out ${timeIst(att.check_out_at)}` : ''}
                    </Fact>
                    {sessions!.length > 1 && (
                      <Fact icon={Clock}>
                        {sessions!.map((x) => `${timeIst(x.check_in_at)}–${x.check_out_at ? timeIst(x.check_out_at) : 'now'}`).join(', ')}
                      </Fact>
                    )}
                    <Fact icon={att.mode === 'wfh' ? Laptop : MapPin}>{att.mode === 'wfh' ? 'Working from home' : 'Inside the Venxr office'}</Fact>
                    {att.auto_closed && <Fact icon={Clock} warn>Auto checked-out — missed punch</Fact>}
                    {att.geo_closed && <Fact icon={MapPin} warn>Auto checked-out — left the office. Check in again when you are back.</Fact>}
                    {streak >= 2 && <Fact icon={Flame} warn>{streak}-day on-time streak</Fact>}
                  </>
                ) : (
                  <Fact icon={wfh.data ? Laptop : MapPin}>
                    {wfh.data ? 'WFH today — check in from anywhere.' : 'Check in when you reach the office.'}
                  </Fact>
                )}
              </View>
            </View>

            <WeekStrip rows={recentRows} />

            {(!att || att.check_out_at) && (
              <Button big label={locating ? 'Getting location…' : att ? 'Check in again' : 'Check in'} onPress={onCheckIn} loading={busy && !locating} disabled={busy} />
            )}
            {att && !att.check_out_at && (
              <Button big label={locating ? 'Getting location…' : 'Check out'} onPress={onCheckOut} loading={busy && !locating} disabled={busy} />
            )}
            {error && <ErrorText>{error.text}</ErrorText>}
            {error?.settings && <Button label="Open settings" variant="secondary" onPress={openSettings} />}
            <Body muted style={st.foot}>Location is read when you check in or out, and while you are checked in at the office.</Body>
          </>
        )}
      </View>

      <MissedCheckoutBanner rows={recentRows} />

      <Section title="Quick actions" />
      <View style={st.actions}>
        <Action icon={CalendarDays} tint="leave" label="Leave" onPress={() => router.push({ pathname: '/request/new', params: { kind: 'leave' } })} />
        <Action icon={Laptop} tint="info" label="WFH" onPress={() => router.push({ pathname: '/request/new', params: { kind: 'wfh' } })} />
        <Action icon={Award} tint="rose" label="Badges" onPress={() => router.push('/badges')} />
        <Action icon={Receipt} tint="danger" label="Expense" onPress={() => router.push('/expense/new')} />
        <Action icon={FileText} tint="success" label="Policies" onPress={() => router.push('/policies')} />
      </View>

      <ThisMonth />
      <RecentRequests />
      <BirthdayBanner />
      <TeamToday />
      <HomeCalendar />
      <View style={{ height: 48 }} />
    </Screen>
    <PipoButton />
    </View>
  );
}

function Fact({ icon: Icon, children, warn }: { icon: typeof Clock; children: React.ReactNode; warn?: boolean }) {
  const c = warn ? tints.danger.fg : colors.navy;
  return (
    <View style={st.fact}>
      <Icon color={c} size={16} strokeWidth={2} style={{ marginTop: 2 }} />
      <Text style={[st.factText, warn && { color: c, fontFamily: fonts.subheading }]}>{children}</Text>
    </View>
  );
}

function Action({ icon, tint, label, onPress }: { icon: typeof Clock; tint: keyof typeof tints; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={({ pressed }) => [st.action, pressed && { opacity: 0.6 }]}>
      <IconTile icon={icon} tint={tint} size={58} />
      <Text style={st.actionText}>{label}</Text>
    </Pressable>
  );
}

// WFH allowance this month (0004 wfh_balance); menstrual tile only for eligible employees, private to them.
function ThisMonth() {
  const q = useWfhBalance();
  const b = q.data;
  if (!b) return null;
  const left = (limit: number, used: number) => Math.max(0, limit - Number(used));
  return (
    <>
      <Section title="This month" action="Request" onAction={() => router.push({ pathname: '/request/new', params: { kind: 'wfh' } })} />
      <View style={st.tiles}>
        <Allowance tint="info" icon={Laptop} title="WFH" left={left(b.wfh_limit, b.wfh_used)} limit={b.wfh_limit} note="Needs manager approval" />
        {b.menstrual_limit != null && (
          <Allowance tint="rose" icon={Droplet} title="Menstrual WFH" left={left(b.menstrual_limit, b.menstrual_used ?? 0)}
            limit={b.menstrual_limit} note="Private · resets on the 1st" />
        )}
      </View>
    </>
  );
}

function Allowance({ tint, icon: Icon, title, left, limit, note }: {
  tint: keyof typeof tints; icon: typeof Clock; title: string; left: number; limit: number; note: string;
}) {
  const t = tints[tint];
  return (
    <View style={[st.allow, { backgroundColor: t.bg }]} accessible accessibilityLabel={`${title}: ${left} of ${limit} days left`}>
      <View style={st.allowIcon}><Icon color={t.fg} size={19} strokeWidth={2} /></View>
      <Text style={[st.allowTitle, { color: t.fg }]}>{title}</Text>
      <Text style={[st.allowN, { color: t.fg }]}>{left}<Text style={st.allowOf}> / {limit} days</Text></Text>
      <Text style={[st.allowNote, { color: t.fg }]}>{note}</Text>
    </View>
  );
}

function RecentRequests() {
  const mine = useMyRequests();
  const menstrualIds = useMyMenstrualIds();
  const rows = (mine.data ?? []).slice(0, 3);
  return (
    <>
      <Section title="My requests" action="View all" onAction={() => router.push('/requests')} />
      <View style={[ui.card, { paddingVertical: 4 }]}>
        {mine.isLoading ? <Loading /> : !rows.length ? <Empty text="No requests yet." /> :
          rows.map((r, i) => <RequestRow key={r.id} r={r} menstrual={menstrualIds.data?.has(r.id)} last={i === rows.length - 1} />)}
      </View>
    </>
  );
}

// Manager home card (PRD M3-4): counts for the team today.
function TeamToday() {
  const me = useMe();
  const { data: hasReports } = useHasReports();
  const show = me.role === 'admin' || me.role === 'super_admin' || Boolean(hasReports);
  const team = useTeamAttendance(todayIst());
  if (!show) return null;

  const rows = team.data ?? [];
  const count = (s: string[]) => rows.filter((r) => s.includes(r.status)).length;
  const tiles = [
    { label: 'In office', tint: 'success' as const, n: count(['in_office']) + rows.filter((r) => r.status === 'checked_out' && r.mode === 'office').length },
    { label: 'WFH', tint: 'info' as const, n: count(['wfh']) + rows.filter((r) => r.status === 'checked_out' && r.mode === 'wfh').length },
    { label: 'On leave', tint: 'leave' as const, n: count(['on_leave']) },
    { label: 'Not in', tint: 'neutral' as const, n: count(['absent']) },
  ];

  return (
    <>
      <Section title="Your team today" action="Open team" onAction={() => router.push('/team')} />
      <View style={ui.card}>
        {team.isLoading ? <Loading /> : team.error ? <ErrorText>{errorMessage(team.error)}</ErrorText> : (
          <View style={st.teamTiles}>
            {tiles.map((t) => (
              <View key={t.label} style={[st.teamTile, { backgroundColor: tints[t.tint].bg }]} accessible accessibilityLabel={`${t.label}: ${t.n}`}>
                <Text style={[st.teamN, { color: tints[t.tint].fg }]}>{t.n}</Text>
                <Text style={[st.teamL, { color: tints[t.tint].fg }]}>{t.label}</Text>
              </View>
            ))}
          </View>
        )}
      </View>
    </>
  );
}

const st = StyleSheet.create({
  brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  brandText: { fontFamily: fonts.display, fontSize: 22, color: colors.white },
  attCard: { marginTop: -92, backgroundColor: colors.white, borderRadius: radius.hero, padding: 20, gap: 16, ...shadow.card },
  attHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  attTitle: { fontFamily: fonts.subheading, fontSize: 15, color: colors.navy },
  attBody: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  ringIn: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center' },
  ringN: { fontFamily: fonts.display, fontSize: 26, letterSpacing: -0.5, color: colors.navy },
  ringL: { fontFamily: fonts.body, fontSize: 11, color: colors.muted },
  facts: { flex: 1, gap: 10 },
  fact: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  factText: { flex: 1, fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.body2 },
  foot: { textAlign: 'center', fontSize: 12, marginTop: -6 },
  actions: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  action: { alignItems: 'center', gap: 8, width: 64 },
  actionText: { fontFamily: fonts.body, fontSize: 13, color: colors.graphite },
  tiles: { flexDirection: 'row', gap: 12 },
  allow: { flex: 1, borderRadius: radius.card, padding: space.sm, gap: 6 },
  allowIcon: { width: 36, height: 36, borderRadius: radius.icon, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  allowTitle: { fontFamily: fonts.strong, fontSize: 13, marginTop: 4 },
  allowN: { fontFamily: fonts.display, fontSize: 26, lineHeight: 30 },
  allowOf: { fontFamily: fonts.strong, fontSize: 15 },
  allowNote: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17 },
  teamTiles: { flexDirection: 'row', gap: space.xs },
  teamTile: { flex: 1, borderRadius: 14, paddingVertical: 12, alignItems: 'center' },
  teamN: { fontFamily: fonts.display, fontSize: 24 },
  teamL: { fontFamily: fonts.body, fontSize: 11 },
});
