import { router } from 'expo-router';
import { Bell } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, H2, Loading, Screen, StatusChip } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { hmm, minutesBetween, timeIst, todayIst } from '../../lib/format';
import { getFix, LocationError, openSettings } from '../../lib/geo';
import {
  useCheckIn, useCheckOut, useConsent, useHasReports, useNotifications, useTeamAttendance, useTodayAttendance, useTodayWfh,
} from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, radius, space } from '../../theme';

// Re-render every 30 s so the counter moves (PRD M1-4). Minutes come from the server's check_in_at.
function useTick(ms: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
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

  const att = today.data;
  const unread = notes.data?.filter((n) => !n.read_at).length ?? 0;
  const busy = locating || checkIn.isPending || checkOut.isPending;

  async function onCheckIn() {
    setError(null);
    if (!consent.data) {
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
    Alert.alert('Check out?', 'This ends your working time for today.', [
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
  const onRefresh = () => { today.refetch(); wfh.refetch(); consent.refetch(); notes.refetch(); };

  return (
    <Screen
      title={`Hi, ${me.full_name.split(' ')[0]}`}
      refreshing={refreshing}
      onRefresh={onRefresh}
      right={
        <Pressable onPress={() => router.push('/notifications')} accessibilityRole="button"
          accessibilityLabel={`Notifications, ${unread} unread`} hitSlop={12}>
          <Bell color={colors.navy} size={26} strokeWidth={2} />
          {unread > 0 && <View style={st.badge}><Text style={st.badgeText}>{unread > 9 ? '9+' : unread}</Text></View>}
        </Pressable>
      }
    >
      <Card>
        <H2>Today</H2>
        {today.isLoading ? <Loading /> : today.error ? (
          <>
            <ErrorText>{errorMessage(today.error)}</ErrorText>
            <Button label="Retry" variant="secondary" onPress={() => today.refetch()} />
          </>
        ) : (
          <>
            {wfh.data && !att && <Body>Working from home today — you can check in from anywhere.</Body>}
            {att && (
              <View style={st.counterRow}>
                <Text style={st.counter} accessibilityLabel={`Worked ${hmm(minutesBetween(att.check_in_at, att.check_out_at, now))} hours`}>
                  {hmm(minutesBetween(att.check_in_at, att.check_out_at, now))}
                </Text>
                <StatusChip status={att.check_out_at ? 'checked_out' : att.mode === 'wfh' ? 'wfh' : 'in_office'} />
              </View>
            )}
            {att && (
              <Body muted>
                In {timeIst(att.check_in_at)}
                {att.check_out_at ? `  ·  Out ${timeIst(att.check_out_at)}` : ''}
                {att.auto_closed ? '  ·  Auto checked-out — missed punch' : ''}
              </Body>
            )}
            <View style={{ height: space.sm }} />
            {!att && (
              <Button big label={locating ? 'Getting location…' : 'Check in'} onPress={onCheckIn} loading={busy && !locating} disabled={busy} />
            )}
            {att && !att.check_out_at && (
              <Button big label={locating ? 'Getting location…' : 'Check out'} onPress={onCheckOut} loading={busy && !locating} disabled={busy} />
            )}
            {att?.check_out_at && <Body>Done for today. See you tomorrow!</Body>}
            {error && <ErrorText>{error.text}</ErrorText>}
            {error?.settings && <Button label="Open settings" variant="secondary" onPress={openSettings} />}
          </>
        )}
      </Card>

      <Card>
        <H2>Quick actions</H2>
        <View style={{ gap: space.xs }}>
          <Button label="Request WFH" variant="secondary" onPress={() => router.push({ pathname: '/request/new', params: { kind: 'wfh' } })} />
          <Button label="Apply for leave" variant="secondary" onPress={() => router.push({ pathname: '/request/new', params: { kind: 'leave' } })} />
        </View>
      </Card>

      <TeamToday />
    </Screen>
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
  const count = (st: string[]) => rows.filter((r) => st.includes(r.status)).length;
  const tiles = [
    { label: 'In office', n: count(['in_office']) + rows.filter((r) => r.status === 'checked_out' && r.mode === 'office').length },
    { label: 'WFH', n: count(['wfh']) + rows.filter((r) => r.status === 'checked_out' && r.mode === 'wfh').length },
    { label: 'On leave', n: count(['on_leave']) },
    { label: 'Not in', n: count(['absent']) },
  ];

  return (
    <Card>
      <H2>Your team today</H2>
      {team.isLoading ? <Loading /> : team.error ? <ErrorText>{errorMessage(team.error)}</ErrorText> : (
        <>
          <View style={st.tiles}>
            {tiles.map((t) => (
              <View key={t.label} style={st.tile} accessible accessibilityLabel={`${t.label}: ${t.n}`}>
                <Text style={st.tileN}>{t.n}</Text>
                <Text style={st.tileL}>{t.label}</Text>
              </View>
            ))}
          </View>
          <Button label="Open team" variant="secondary" onPress={() => router.push('/team')} />
        </>
      )}
    </Card>
  );
}

const st = StyleSheet.create({
  counterRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  counter: { fontFamily: fonts.heading, fontSize: 56, color: colors.navy },
  badge: { position: 'absolute', top: -6, right: -8, backgroundColor: colors.coral, borderRadius: radius.pill, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeText: { fontFamily: fonts.button, fontSize: 10, color: colors.navy },
  tiles: { flexDirection: 'row', gap: space.xs, marginBottom: space.sm },
  tile: { flex: 1, backgroundColor: colors.lavender, borderRadius: 12, paddingVertical: space.sm, alignItems: 'center' },
  tileN: { fontFamily: fonts.heading, fontSize: 24, color: colors.navy },
  tileL: { fontFamily: fonts.body, fontSize: 12, color: colors.navy },
});
