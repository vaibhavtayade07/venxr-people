import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Hero, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { todayIst } from '../lib/format';
import { useCarryForward, useDeleteLeaveType, useLeavePools, useLeaveTypes, useSaveLeavePool, useSaveLeaveType } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { LeavePool, LeaveType } from '../lib/types';
import { colors, fonts, space, tints } from '../theme';

// M2.1: HR sets leave types and yearly balances. A type either shares a pool (0007: the 24-day "regular" pool for
// Casual, Sick and Earned) or has its own yearly quota. Private types (e.g. Mental health) never store a reason.
// Writes are admin-only by RLS; balances everywhere read these numbers, so changes apply at once.
export default function LeaveTypes() {
  const me = useMe();
  const types = useLeaveTypes();
  const pools = useLeavePools();
  const [adding, setAdding] = useState(false);
  const canEdit = me.role === 'admin' || me.role === 'super_admin';
  const pool = pools.data?.[0];

  return (
    <Screen refreshing={types.isRefetching} onRefresh={() => { types.refetch(); pools.refetch(); }}
      hero={<Hero underHeader eyebrow="Leave" title="Leave types" />}>
      <Stack.Screen options={{ title: '' }} />
      {types.isLoading || pools.isLoading ? <Loading /> : types.error ? <ErrorText>{errorMessage(types.error)}</ErrorText> : (
        <>
          {pool && <PoolCard pool={pool} canEdit={canEdit} members={(types.data ?? []).filter((t) => t.pool === pool.name).map((t) => t.name)} />}
          {(types.data ?? []).map((t) => <TypeCard key={t.id} type={t} pool={pool?.name ?? null} canEdit={canEdit} />)}
          {canEdit && (adding
            ? <TypeCard pool={pool?.name ?? null} canEdit onDone={() => setAdding(false)} />
            : <Button label="Add a leave type" variant="secondary" onPress={() => setAdding(true)} />)}
          {canEdit && <CarryCard />}
        </>
      )}
      <View style={{ height: 24 }} />
    </Screen>
  );
}

const validDays = (n: number) => Number.isFinite(n) && n >= 0 && n <= 365;

function PoolCard({ pool, canEdit, members }: { pool: LeavePool; canEdit: boolean; members: string[] }) {
  const save = useSaveLeavePool();
  const [quota, setQuota] = useState(String(pool.yearly_quota));
  const [carry, setCarry] = useState(String(pool.carry_max));
  const [msg, setMsg] = useState('');
  const submit = () => {
    const n = Number(quota);
    const c = Number(carry);
    if (!validDays(n) || !validDays(c)) return setMsg('Enter days between 0 and 365.');
    save.mutate({ name: pool.name, yearly_quota: n, carry_max: c }, { onSuccess: () => setMsg('Saved.'), onError: (e) => setMsg(errorMessage(e)) });
  };
  return (
    <Card style={{ backgroundColor: tints.leave.bg }}>
      <Text style={st.title}>Shared pool · {pool.name}</Text>
      <Body muted style={{ marginBottom: space.xs }}>{members.length ? `${members.join(', ')} share these days.` : 'No type uses this pool yet.'}</Body>
      {canEdit ? (
        <>
          <Field label="Days per year" value={quota} onChangeText={setQuota} keyboardType="decimal-pad" />
          <Field label="Unused days carried to next year (max)" value={carry} onChangeText={setCarry} keyboardType="decimal-pad" />
          {msg ? <Body style={{ color: msg === 'Saved.' ? tints.success.fg : tints.danger.fg }}>{msg}</Body> : null}
          <Button label="Save pool" onPress={submit} loading={save.isPending} />
        </>
      ) : <Body>{pool.yearly_quota} days per year{pool.carry_max ? ` · up to ${pool.carry_max} carried forward` : ''}</Body>}
    </Card>
  );
}

function TypeCard({ type, pool, canEdit, onDone }: { type?: LeaveType; pool: string | null; canEdit: boolean; onDone?: () => void }) {
  const save = useSaveLeaveType();
  const del = useDeleteLeaveType();
  const [name, setName] = useState(type?.name ?? '');
  const [pooled, setPooled] = useState(type ? type.pool != null : false);
  const [quota, setQuota] = useState(String(type?.yearly_quota ?? 0));
  const [carry, setCarry] = useState(String(type?.carry_max ?? 0));
  const [isPrivate, setIsPrivate] = useState(type?.is_private ?? false);
  const [msg, setMsg] = useState('');

  if (!canEdit && type) {
    return (
      <Card>
        <Text style={st.title}>{type.name}</Text>
        <Body muted>
          {type.pool ? `Shares the ${type.pool} pool` : `${type.yearly_quota} days per year`}
          {!type.pool && type.carry_max ? ` · up to ${type.carry_max} carried forward` : ''}{type.is_private ? ' · private' : ''}
        </Body>
      </Card>
    );
  }

  const submit = () => {
    const n = Number(quota);
    const c = Number(carry);
    if (!name.trim()) return setMsg('Give the leave type a name.');
    if (!pooled && (!validDays(n) || !validDays(c))) return setMsg('Enter days between 0 and 365.');
    save.mutate(
      {
        id: type?.id, name: name.trim(), pool: pooled ? pool : null, yearly_quota: pooled ? (type?.yearly_quota ?? 0) : n, is_private: isPrivate,
        carry_max: pooled ? (type?.carry_max ?? 0) : c,
      },
      { onSuccess: () => { setMsg('Saved.'); onDone?.(); }, onError: (e) => setMsg(errorMessage(e)) },
    );
  };
  const remove = () => Alert.alert('Delete leave type?', `${type!.name} will no longer be offered. Types already used in requests cannot be deleted.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => del.mutate(type!.id, { onError: (e) => setMsg(errorMessage(e).includes('foreign key') ? 'This type is already used in requests, so it cannot be deleted.' : errorMessage(e)) }) },
  ]);

  return (
    <Card>
      <Text style={st.title}>{type ? type.name : 'New leave type'}</Text>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Bereavement" />
      {pool && (
        <View style={st.switchRow}>
          <Body style={{ flex: 1 }}>Shares the {pool} pool</Body>
          <Switch value={pooled} onValueChange={setPooled} trackColor={{ true: colors.navy }} accessibilityLabel={`Shares the ${pool} pool`} />
        </View>
      )}
      {!pooled && <Field label="Days per year" value={quota} onChangeText={setQuota} keyboardType="decimal-pad" />}
      {!pooled && <Field label="Unused days carried to next year (max)" value={carry} onChangeText={setCarry} keyboardType="decimal-pad" />}
      <View style={st.switchRow}>
        <Body style={{ flex: 1 }}>Private (no reason asked; manager sees the type only)</Body>
        <Switch value={isPrivate} onValueChange={setIsPrivate} trackColor={{ true: colors.navy }} accessibilityLabel="Private leave type" />
      </View>
      {msg ? <Body style={{ color: msg === 'Saved.' ? tints.success.fg : tints.danger.fg, marginBottom: space.xs }}>{msg}</Body> : null}
      <View style={{ gap: space.xs }}>
        <Button label={type ? 'Save changes' : 'Add leave type'} onPress={submit} loading={save.isPending} />
        {type && <Button label="Delete" variant="secondary" color={tints.danger.fg} onPress={remove} loading={del.isPending} />}
        {!type && onDone && <Button label="Cancel" variant="secondary" onPress={onDone} />}
      </View>
    </Card>
  );
}

// M2.8: after 31 Dec, HR carries each person's unused days (up to each limit above) into the new year.
function CarryCard() {
  const carry = useCarryForward();
  const thisYear = Number(todayIst().slice(0, 4));
  const year = todayIst().slice(5) < '12-01' ? thisYear - 1 : thisYear; // in December, offer this year
  const run = () => Alert.alert(
    `Carry ${year} leave into ${year + 1}?`,
    'Each person keeps their unused days, up to the limits above. Running it again recomputes the same numbers.',
    [{ text: 'Cancel', style: 'cancel' }, {
      text: 'Carry forward',
      onPress: () => carry.mutate(year, {
        onSuccess: (n) => Alert.alert('Done', `${n} balance${n === 1 ? '' : 's'} got carried days for ${year + 1}.`),
        onError: (e) => Alert.alert('Could not carry leave forward', errorMessage(e)),
      }),
    }],
  );
  return (
    <Card>
      <Text style={st.title}>Carry forward</Text>
      <Body muted style={{ marginBottom: space.xs }}>Run after 31 Dec, once the year's leave is approved. Carried days add to next year's balance.</Body>
      <Button label={`Carry ${year} leave into ${year + 1}`} variant="secondary" onPress={run} loading={carry.isPending} />
    </Card>
  );
}

const st = {
  title: { fontFamily: fonts.strong, fontSize: 16, color: colors.navy, marginBottom: space.xs },
  switchRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm, marginBottom: space.sm },
};
