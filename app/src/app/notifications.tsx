import { router, Stack, type Href } from 'expo-router';
import { Droplet } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { MissedCheckoutBanner, useRecentAttendance } from '../components/AttendanceExtras';
import { Body, Empty, ErrorText, Loading, Screen, Section, Segmented } from '../components/ui';
import { useMarkAllRead, useMarkRead, useNotifications, useWfhBalance } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Notification } from '../lib/types';
import { colors, fonts, radius, tints } from '../theme';

type Filter = 'all' | 'attendance' | 'requests';

// Titles come from notify() calls in the migrations.
const isAttendance = (n: Notification) => /check/i.test(n.title);
const isRequest = (n: Notification) => n.link?.startsWith('/request') || n.link?.startsWith('/expense') || /request|expense/i.test(n.title);
const needsAction = (n: Notification) =>
  !n.read_at && (n.link === '/approve' || n.title === 'New request' || n.title === 'Badge nomination' || n.title === 'Expense sent back'
    || n.title.startsWith('Please') || n.title.startsWith('Appraisal') || n.title === 'Goal to agree' || n.title === 'Feedback requested');

function ago(iso: string): string {
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 60) return mins <= 1 ? 'Just now' : `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.floor(mins / 60)} h ago`;
  return `${Math.floor(mins / 1440)} d ago`;
}

export default function Notifications() {
  const q = useNotifications();
  const markRead = useMarkRead();
  const markAll = useMarkAllRead();
  const recent = useRecentAttendance();
  const wfh = useWfhBalance();
  const [filter, setFilter] = useState<Filter>('all');

  const all = q.data ?? [];
  const list = all.filter((n) => filter === 'all' || (filter === 'attendance' ? isAttendance(n) : isRequest(n)));
  const action = list.filter(needsAction);
  const earlier = list.filter((n) => !needsAction(n));
  const unread = all.some((n) => !n.read_at);
  const menstrualLeft = wfh.data?.menstrual_limit != null ? wfh.data.menstrual_limit - Number(wfh.data.menstrual_used ?? 0) : 0;

  const open = (n: Notification) => {
    if (!n.read_at) markRead.mutate(n.id);
    if (n.link) router.push(n.link as Href);
  };

  return (
    <Screen refreshing={q.isRefetching} onRefresh={() => { q.refetch(); recent.refetch(); wfh.refetch(); }}>
      <Stack.Screen options={{
        headerRight: () => unread ? (
          <Pressable onPress={() => markAll.mutate()} accessibilityRole="button" hitSlop={10}>
            <Text style={st.markAll}>Mark all read</Text>
          </Pressable>
        ) : null,
      }} />
      <Segmented value={filter} onChange={setFilter} options={[
        { value: 'all', label: `All · ${all.length}` },
        { value: 'attendance', label: `Attendance · ${all.filter(isAttendance).length}` },
        { value: 'requests', label: `Requests · ${all.filter(isRequest).length}` },
      ]} />

      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> : (
        <>
          {filter !== 'requests' && <MissedCheckoutBanner rows={recent.data ?? []} />}
          {filter !== 'attendance' && menstrualLeft > 0 && (
            <Pressable onPress={() => router.push('/request/new?kind=wfh')} accessibilityRole="button"
              style={[st.private, { backgroundColor: tints.rose.bg }]}>
              <Droplet color={tints.rose.fg} size={20} strokeWidth={2} />
              <View style={{ flex: 1 }}>
                <Text style={[st.title, { color: tints.rose.fg }]}>{menstrualLeft} menstrual WFH day{menstrualLeft === 1 ? '' : 's'} left</Text>
                <Body muted style={{ fontSize: 12 }}>They expire at month end and don't carry over. Only you can see this reminder.</Body>
              </View>
            </Pressable>
          )}

          {action.length > 0 && <Section title="Needs action" />}
          {action.length > 0 && (
            <View style={st.card}>
              {action.map((n, i) => <Item key={n.id} n={n} onPress={() => open(n)} last={i === action.length - 1} />)}
            </View>
          )}

          {earlier.length > 0 && <Section title="Earlier" />}
          <View style={st.card}>
            {earlier.map((n, i) => <Item key={n.id} n={n} onPress={() => open(n)} last={i === earlier.length - 1} />)}
          </View>
          {!list.length && <Empty text="No notifications yet." />}
        </>
      )}
    </Screen>
  );
}

function Item({ n, onPress, last }: { n: Notification; onPress: () => void; last?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${n.read_at ? '' : 'Unread. '}${n.title}. ${n.body ?? ''}`}
      style={({ pressed }) => [st.item, last && { borderBottomWidth: 0 }, pressed && { opacity: 0.6 }]}>
      <View style={{ flex: 1 }}>
        <Text style={[st.title, { fontFamily: n.read_at ? fonts.body : fonts.strong }]}>{n.title}</Text>
        {n.body ? <Body muted style={{ fontSize: 13 }}>{n.body}</Body> : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 6 }}>
        <Text style={st.ago}>{ago(n.created_at)}</Text>
        {!n.read_at && <View style={st.dot} />}
      </View>
    </Pressable>
  );
}

const st = StyleSheet.create({
  card: { backgroundColor: colors.white, borderRadius: radius.card, paddingHorizontal: 16 },
  markAll: { fontFamily: fonts.strong, fontSize: 13, color: colors.white },
  item: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colors.divider },
  title: { fontFamily: fonts.strong, fontSize: 14, color: colors.navy },
  ago: { fontFamily: fonts.body, fontSize: 11, color: colors.grey },
  dot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.coral },
  private: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, marginTop: 16 },
});
