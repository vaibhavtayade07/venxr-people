import { router, Stack, useLocalSearchParams } from 'expo-router';
import { Droplet, Info, Laptop } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { DateField } from '../../components/DateField';
import { PoolBar } from '../../components/PoolBar';
import { Body, Button, Card, ErrorText, Field, Label, Loading, Screen, Segmented } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { addDays, initials, todayIst, weekdays } from '../../lib/format';
import {
  useBalances, useCreateRequest, useEmployee, useHolidays, useLeaveTypes, useRequestMenstrualWfh, useWfhBalance,
} from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { DayPart, ReqKind } from '../../lib/types';
import { colors, fonts, radius, space, tints } from '../../theme';

type FormKind = ReqKind | 'menstrual';

const MONTH = new Date().toLocaleDateString('en-IN', { month: 'long', timeZone: 'Asia/Kolkata' });
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

// Selectable card (design: leave type / request type). `fill` is the selected background.
function Option({ title, sub, on, fill, icon: Icon, onPress }: {
  title: string; sub: string; on: boolean; fill: string; icon?: typeof Laptop; onPress: () => void;
}) {
  return (
    <Pressable onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: on }}
      style={[st.option, on && { backgroundColor: fill, borderColor: fill }]}>
      {Icon ? <View style={[st.optIcon, on && { backgroundColor: 'rgba(255,255,255,0.2)' }]}><Icon color={on ? colors.white : colors.navy} size={18} strokeWidth={2} /></View> : null}
      <Text style={[st.optTitle, on && { color: colors.white }]}>{title}</Text>
      <Text style={[st.optSub, on && { color: colors.white }]}>{sub}</Text>
    </Pressable>
  );
}

export default function NewRequest() {
  const params = useLocalSearchParams<{ kind?: ReqKind }>();
  const types = useLeaveTypes();
  const balances = useBalances();
  const create = useCreateRequest();
  const menstrual = useRequestMenstrualWfh();
  const wfh = useWfhBalance();
  const me = useMe();
  const manager = useEmployee(me.manager_id);
  const holidays = useHolidays();
  const skip = (holidays.data ?? []).map((h) => h.day);
  const eligible = wfh.data?.menstrual_limit != null;
  const today = todayIst();

  const [kind, setKind] = useState<FormKind>(params.kind === 'leave' ? 'leave' : 'wfh');
  const [leaveTypeId, setLeaveTypeId] = useState<string | null>(null);
  const [start, setStart] = useState(today);
  const [end, setEnd] = useState(today);
  const [dayPart, setDayPart] = useState<DayPart>('full');
  const [reason, setReason] = useState('');
  const [repeat, setRepeat] = useState<'1' | '4' | '8'>('1'); // M3.6: regular WFH on the same weekday for N weeks
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!leaveTypeId && types.data?.length) setLeaveTypeId(types.data[0].id);
  }, [types.data, leaveTypeId]);

  const single = start === end;
  const weeks = kind === 'wfh' && single ? Number(repeat) : 1;
  // The same weekday each week, skipping holidays.
  const series = Array.from({ length: weeks }, (_, i) => addDays(start, 7 * i)).filter((d) => !skip.includes(d));
  const weekday = new Date(`${start}T00:00:00Z`).toLocaleDateString('en-IN', { weekday: 'long', timeZone: 'UTC' });
  const days = kind === 'menstrual' ? weekdays(start, start, skip)
    : !single || dayPart === 'full' ? weekdays(start, end, skip) : weekdays(start, end, skip) > 0 ? 0.5 : 0;
  const isLeave = kind === 'leave';
  const leaveType = types.data?.find((t) => t.id === leaveTypeId);
  const isPrivate = isLeave && Boolean(leaveType?.is_private);
  const bucket = leaveTypeId ? balances.data?.bucketOf(leaveTypeId) : undefined;
  const regular = balances.data?.buckets.find((b) => b.key === 'regular');

  async function submit() {
    setError(null);
    if (kind === 'menstrual') {
      try {
        const r = await menstrual.mutateAsync(start);
        return router.replace(`/request/${r.id}`);
      } catch (e) {
        return setError(errorMessage(e));
      }
    }
    if (!isPrivate && !reason.trim()) return setError('Please add a reason.');
    if (isLeave && !leaveTypeId) return setError('Please choose a leave type.');
    if (weeks > 1) return submitSeries();
    try {
      const r = await create.mutateAsync({
        kind, start, end, dayPart: single ? dayPart : 'full', leaveTypeId: isLeave ? leaveTypeId : null,
        reason: isPrivate ? '' : reason.trim(),
      });
      router.replace(`/request/${r.id}`);
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  // One request per date, each checked by the server (monthly WFH limit, overlaps); failures are listed, not fatal.
  async function submitSeries() {
    const failed: string[] = [];
    for (const d of series) {
      try {
        await create.mutateAsync({ kind: 'wfh', start: d, end: d, dayPart, leaveTypeId: null, reason: reason.trim() });
      } catch (e) {
        failed.push(`${d.slice(8)}/${d.slice(5, 7)}: ${errorMessage(e)}`);
      }
    }
    const sent = series.length - failed.length;
    Alert.alert(
      sent ? `Requested ${sent} ${weekday}${sent === 1 ? '' : 's'}` : 'No WFH requested',
      failed.length ? `Not requested:\n${failed.join('\n')}` : 'Each one goes to your manager for approval.',
      [{ text: 'OK', onPress: () => sent && router.back() }],
    );
  }

  const left = (limit: number, used: number | null | undefined) => Math.max(0, limit - Number(used ?? 0));

  return (
    <Screen>
      <Stack.Screen options={{ title: isLeave ? 'Apply leave' : 'Request work from home' }} />

      <Segmented value={isLeave ? 'leave' : 'wfh'} onChange={(v) => setKind(v === 'leave' ? 'leave' : 'wfh')}
        options={[{ value: 'wfh', label: 'Work from home' }, { value: 'leave', label: 'Leave' }]} />

      {!isLeave && (
        <>
          <Label>Request type</Label>
          <View style={st.grid}>
            <Option icon={Laptop} title="Regular WFH" sub="Needs manager approval" on={kind === 'wfh'} fill={colors.navy} onPress={() => setKind('wfh')} />
            {eligible && (
              <Option icon={Droplet} title="Menstrual WFH" sub="Private · approved automatically" on={kind === 'menstrual'}
                fill={tints.rose.fg} onPress={() => { setKind('menstrual'); setEnd(start); }} />
            )}
          </View>
          {wfh.data && (
            <View style={[st.entitle, { backgroundColor: kind === 'menstrual' ? tints.rose.bg : tints.info.bg }]}>
              <Text style={[st.entitleEyebrow, { color: kind === 'menstrual' ? tints.rose.fg : tints.info.fg }]}>{MONTH.toUpperCase()} ENTITLEMENT</Text>
              <Text style={[st.entitleN, { color: kind === 'menstrual' ? tints.rose.fg : tints.info.fg }]}>
                {kind === 'menstrual' ? left(wfh.data.menstrual_limit ?? 0, wfh.data.menstrual_used) : left(wfh.data.wfh_limit, wfh.data.wfh_used)}
                <Text style={st.entitleOf}> of {kind === 'menstrual' ? wfh.data.menstrual_limit : wfh.data.wfh_limit} days left</Text>
              </Text>
              <View style={st.note}>
                <Info color={colors.navy} size={16} strokeWidth={2} style={{ marginTop: 2 }} />
                <Body style={{ flex: 1, fontSize: 13 }}>
                  {kind === 'menstrual'
                    ? 'One day at a time. Your manager and team see it only as WFH. Unused days don\'t carry over.'
                    : 'Unused days don\'t carry over. You get fresh days on the 1st.'}
                </Body>
              </View>
            </View>
          )}
        </>
      )}

      {isLeave && (
        types.isLoading ? <Loading /> : (
          <>
            {regular && <PoolBar b={regular} />}
            <Label>Leave type</Label>
            <View style={st.grid}>
              {(types.data ?? []).map((t) => {
                const b = balances.data?.bucketOf(t.id);
                const sub = !b ? `${t.yearly_quota} a year`
                  : t.pool ? `From your ${fmt(b.quota)}` : `${fmt(b.available)} of ${fmt(b.quota)} left · separate`;
                return (
                  <Option key={t.id} title={t.name} sub={sub}
                    on={leaveTypeId === t.id} fill={t.is_private ? tints.rose.fg : tints.leave.fg} onPress={() => setLeaveTypeId(t.id)} />
                );
              })}
            </View>
            {isPrivate && bucket && (
              <View style={[st.note, { backgroundColor: tints.rose.bg, marginTop: 0, marginBottom: space.sm }]}>
                <Info color={tints.rose.fg} size={16} strokeWidth={2} style={{ marginTop: 2 }} />
                <Body style={{ flex: 1, fontSize: 13 }}>
                  {fmt(bucket.quota)} days a year{regular ? `, on top of your ${fmt(regular.quota)} regular days` : ''}. Taking one won't touch your regular balance.
                </Body>
              </View>
            )}
          </>
        )
      )}

      {kind === 'menstrual' ? (
        <DateField label="Date" value={start} minimumDate={addDays(today, -7)} onChange={(v) => { setStart(v); setEnd(v); }} />
      ) : (
        <>
          {single && (
            <>
              <Label>Duration</Label>
              <Segmented value={dayPart} onChange={setDayPart} options={[
                { value: 'full', label: 'Full day' }, { value: 'first_half', label: '1st half' }, { value: 'second_half', label: '2nd half' },
              ]} />
            </>
          )}
          <View style={{ flexDirection: 'row', gap: 12 }}>
            <DateField label="From" value={start} minimumDate={addDays(today, -7)}
              onChange={(v) => { setStart(v); if (end < v) setEnd(v); }} />
            <DateField label="To" value={end} minimumDate={start} onChange={setEnd} />
          </View>
          {kind === 'wfh' && single && (
            <>
              <Label>Repeat every {weekday}</Label>
              <Segmented value={repeat} onChange={setRepeat} options={[
                { value: '1', label: 'Just once' }, { value: '4', label: '4 weeks' }, { value: '8', label: '8 weeks' },
              ]} />
            </>
          )}
          {!isPrivate && (
            <Field label="Reason" value={reason} onChangeText={setReason} multiline maxLength={500} placeholder="A short note for your manager" />
          )}
        </>
      )}

      <Card style={st.summary}>
        <Body muted>{days === 0 ? 'Selected dates are only weekends or holidays.'
          : weeks > 1 ? `${series.length} requests: every ${weekday} for ${weeks} weeks, holidays skipped`
          : `${fmt(days)} working day${days === 1 ? '' : 's'}`}</Body>
        <Body muted style={{ fontSize: 12 }}>Weekends & holidays not counted</Body>
      </Card>

      {kind !== 'menstrual' && (
        <Card style={st.goes}>
          <View style={st.avatar}><Text style={st.avatarText}>{manager.data ? initials(manager.data.full_name) : 'HR'}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={st.goesTitle}>Goes to {manager.data?.full_name ?? 'HR'}</Text>
            {isPrivate && (
              <Body muted style={{ fontSize: 12 }}>They see "{leaveType?.name} leave · {fmt(days)} day{days === 1 ? '' : 's'}" only. No reason is shared.</Body>
            )}
          </View>
        </Card>
      )}

      {days > 0 && weeks === 1 && (isLeave ? bucket : kind === 'wfh' && wfh.data) && (
        <View style={st.after}>
          <Text style={st.afterLabel}>After this request</Text>
          <Text style={st.afterN}>
            {isLeave && bucket
              ? `${fmt(Math.max(0, bucket.available - days))} of ${fmt(bucket.quota)} ${bucket.key === 'regular' ? 'regular' : bucket.name.toLowerCase()}`
              : `${fmt(Math.max(0, left(wfh.data!.wfh_limit, wfh.data!.wfh_used) - days))} of ${wfh.data!.wfh_limit} WFH this month`}
          </Text>
        </View>
      )}
      <ErrorText>{error}</ErrorText>
      <Button
        label={kind === 'menstrual' ? 'Mark menstrual WFH' : isLeave ? 'Send for approval' : weeks > 1 ? `Request ${series.length} WFH days` : 'Request WFH'}
        onPress={submit}
        loading={kind === 'menstrual' ? menstrual.isPending : create.isPending}
        disabled={days === 0}
        color={kind === 'menstrual' ? tints.rose.fg : undefined}
      />
    </Screen>
  );
}

const st = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: space.sm },
  option: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.white, borderWidth: 1.5, borderColor: colors.periwinkle, borderRadius: radius.input, padding: 14, gap: 2 },
  optIcon: { width: 32, height: 32, borderRadius: 10, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  optTitle: { fontFamily: fonts.heading, fontSize: 16, color: colors.navy },
  optSub: { fontFamily: fonts.body, fontSize: 12, lineHeight: 17, color: colors.muted },
  entitle: { borderRadius: radius.card, padding: space.sm, marginBottom: space.sm, gap: 4 },
  entitleEyebrow: { fontFamily: fonts.strong, fontSize: 12, letterSpacing: 1 },
  entitleN: { fontFamily: fonts.display, fontSize: 30 },
  entitleOf: { fontFamily: fonts.strong, fontSize: 15 },
  note: { flexDirection: 'row', gap: 8, backgroundColor: colors.white, borderRadius: 14, padding: 12, marginTop: 8 },
  summary: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 14 },
  goes: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
  avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.lavender, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.heading, fontSize: 13, color: colors.navy },
  goesTitle: { fontFamily: fonts.strong, fontSize: 14, color: colors.graphite },
  after: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 4, marginBottom: 12 },
  afterLabel: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  afterN: { fontFamily: fonts.strong, fontSize: 14, color: colors.navy },
});
