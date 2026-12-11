import { router } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { addDays, isoDow, rangeLabel, todayIst } from '../lib/format';
import { useHolidays, useMyMenstrualIds, useMyRequests } from '../lib/queries';
import { colors, fonts, radius, space, tints } from '../theme';
import { Card, Section } from './ui';

// Month calendar for Home: company holidays plus the caller's own leave and WFH (approved and pending).
type Kind = 'holiday' | 'leave' | 'menstrual' | 'wfh';
const TINT: Record<Kind, keyof typeof tints> = { holiday: 'warning', leave: 'leave', menstrual: 'rose', wfh: 'info' };
const LABEL: Record<Kind, string> = { holiday: 'Holiday', leave: 'Leave', menstrual: 'Menstrual WFH', wfh: 'WFH' };
const RANK: Record<Kind, number> = { holiday: 0, leave: 1, menstrual: 2, wfh: 3 }; // one colour per day: lowest wins
const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

type Mark = { kind: Kind; pending: boolean; label: string };
type Item = { key: string; start: string; end: string; kind: Kind; pending: boolean; title: string; id?: string };

export function HomeCalendar() {
  const today = todayIst();
  const [month, setMonth] = useState(today.slice(0, 7)); // YYYY-MM
  const holidays = useHolidays();
  const requests = useMyRequests();
  const menstrualIds = useMyMenstrualIds();

  const [y, m] = month.split('-').map(Number);
  const first = `${month}-01`;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const last = `${month}-${String(days).padStart(2, '0')}`;
  const holidayDays = new Set((holidays.data ?? []).map((h) => h.day));

  const items: Item[] = [];
  for (const h of holidays.data ?? []) {
    if (h.day >= first && h.day <= last) items.push({ key: `h${h.day}`, start: h.day, end: h.day, kind: 'holiday', pending: false, title: h.name });
  }
  for (const r of requests.data ?? []) {
    if ((r.status !== 'approved' && r.status !== 'pending') || r.end_date < first || r.start_date > last) continue;
    const kind: Kind = r.kind === 'leave' ? 'leave' : menstrualIds.data?.has(r.id) ? 'menstrual' : 'wfh';
    const name = kind === 'leave' ? `${r.leave_type?.name ?? ''} leave`.trim() : LABEL[kind];
    const half = r.day_part === 'full' ? '' : ' · Half day';
    items.push({ key: r.id, id: r.id, start: r.start_date, end: r.end_date, kind, pending: r.status === 'pending', title: name + half });
  }
  items.sort((a, b) => a.start.localeCompare(b.start) || RANK[a.kind] - RANK[b.kind]);

  // Day marks. Leave and WFH count only working days (Mon–Fri, not holidays), as the server does.
  const marks = new Map<string, Mark>();
  for (const it of items) {
    for (let d = it.start < first ? first : it.start; d <= it.end && d <= last; d = addDays(d, 1)) {
      if (it.kind !== 'holiday' && (isoDow(d) > 5 || holidayDays.has(d))) continue;
      const cur = marks.get(d);
      if (!cur || RANK[it.kind] < RANK[cur.kind]) marks.set(d, { kind: it.kind, pending: it.pending, label: it.title });
    }
  }

  const cells: (string | null)[] = Array(isoDow(first) - 1).fill(null);
  for (let d = 1; d <= days; d++) cells.push(`${month}-${String(d).padStart(2, '0')}`);
  while (cells.length % 7) cells.push(null);

  const shift = (n: number) => {
    const d = new Date(Date.UTC(y, m - 1 + n, 1));
    setMonth(d.toISOString().slice(0, 7));
  };
  const title = new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const used = new Set(items.map((i) => i.kind));

  return (
    <>
      <Section title="Calendar" action="Holidays" onAction={() => router.push('/holidays')} />
      <Card>
        <View style={st.head}>
          <Pressable onPress={() => shift(-1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Previous month">
            <ChevronLeft color={colors.navy} size={22} />
          </Pressable>
          <Pressable onPress={() => setMonth(today.slice(0, 7))} accessibilityRole="button" accessibilityLabel={`${title}, go to this month`}>
            <Text style={st.month}>{title}</Text>
          </Pressable>
          <Pressable onPress={() => shift(1)} hitSlop={10} accessibilityRole="button" accessibilityLabel="Next month">
            <ChevronRight color={colors.navy} size={22} />
          </Pressable>
        </View>

        <View style={st.grid}>
          {DOW.map((d, i) => <Text key={`d${i}`} style={[st.dow, i > 4 && st.weekend]}>{d}</Text>)}
          {cells.map((d, i) => {
            if (!d) return <View key={`e${i}`} style={st.cell} />;
            const mk = marks.get(d);
            const t = mk ? tints[TINT[mk.kind]] : null;
            const isToday = d === today;
            return (
              <View key={d} style={st.cell} accessible
                accessibilityLabel={`${Number(d.slice(8))}${isToday ? ', today' : ''}${mk ? `, ${mk.label}${mk.pending ? ', pending' : ''}` : ''}`}>
                <View style={[
                  st.day,
                  t && (mk!.pending ? { borderWidth: 1.5, borderStyle: 'dashed', borderColor: t.fg } : { backgroundColor: t.bg }),
                  isToday && st.today,
                ]}>
                  <Text style={[st.num, isoDow(d) > 5 && st.weekend, t && { color: t.fg, fontFamily: fonts.strong }, isToday && { color: colors.navy, fontFamily: fonts.strong }]}>
                    {Number(d.slice(8))}
                  </Text>
                </View>
              </View>
            );
          })}
        </View>

        {used.size > 0 && (
          <View style={st.legend}>
            {(Object.keys(LABEL) as Kind[]).filter((k) => used.has(k)).map((k) => (
              <View key={k} style={st.legendItem}>
                <View style={[st.dot, { backgroundColor: tints[TINT[k]].fg }]} />
                <Text style={st.legendText}>{LABEL[k]}</Text>
              </View>
            ))}
            {items.some((i) => i.pending) && (
              <View style={st.legendItem}>
                <View style={[st.dot, st.dotPending]} />
                <Text style={st.legendText}>Pending</Text>
              </View>
            )}
          </View>
        )}

        {items.length === 0 ? (
          <Text style={st.empty}>No holidays, leave or WFH this month.</Text>
        ) : (
          items.map((it) => {
            const row = (
              <>
                <View style={[st.dot, { backgroundColor: tints[TINT[it.kind]].fg }]} />
                <Text style={st.when}>{rangeLabel(it.start, it.end)}</Text>
                <Text style={st.what} numberOfLines={1}>{it.title}{it.pending ? ' · Pending' : ''}</Text>
              </>
            );
            return it.id ? (
              <Pressable key={it.key} style={st.row} accessibilityRole="link" onPress={() => router.push(`/request/${it.id}`)}>{row}</Pressable>
            ) : (
              <View key={it.key} style={st.row}>{row}</View>
            );
          })
        )}
      </Card>
    </>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.sm },
  month: { fontFamily: fonts.strong, fontSize: 16, color: colors.navy },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  dow: { width: `${100 / 7}%`, textAlign: 'center', fontFamily: fonts.subheading, fontSize: 12, color: colors.body2, paddingBottom: 6 },
  weekend: { color: colors.body2, opacity: 0.6 },
  cell: { width: `${100 / 7}%`, height: 42, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  today: { borderWidth: 2, borderColor: colors.navy, borderStyle: 'solid' },
  num: { fontFamily: fonts.body, fontSize: 14, color: colors.graphite },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, marginTop: space.sm, paddingTop: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendText: { fontFamily: fonts.body, fontSize: 12, color: colors.body2 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  dotPending: { backgroundColor: 'transparent', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.body2 },
  empty: { fontFamily: fonts.body, fontSize: 13, color: colors.body2, marginTop: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.line },
  when: { fontFamily: fonts.subheading, fontSize: 13, color: colors.navy, minWidth: 92 },
  what: { flex: 1, fontFamily: fonts.body, fontSize: 13, color: colors.graphite },
});
