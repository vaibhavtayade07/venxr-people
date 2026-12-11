import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Switch, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Hero, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { useDeleteLeaveType, useLeavePools, useLeaveTypes, useSaveLeavePool, useSaveLeaveType } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { LeaveType } from '../lib/types';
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
        </>
      )}
      <View style={{ height: 24 }} />
    </Screen>
  );
}

function PoolCard({ pool, canEdit, members }: { pool: { name: string; yearly_quota: number }; canEdit: boolean; members: string[] }) {
  const save = useSaveLeavePool();
  const [quota, setQuota] = useState(String(pool.yearly_quota));
  const [msg, setMsg] = useState('');
  const submit = () => {
    const n = Number(quota);
    if (!Number.isFinite(n) || n < 0 || n > 365) return setMsg('Enter days between 0 and 365.');
    save.mutate({ name: pool.name, yearly_quota: n }, { onSuccess: () => setMsg('Saved.'), onError: (e) => setMsg(errorMessage(e)) });
  };
  return (
    <Card style={{ backgroundColor: tints.leave.bg }}>
      <Text style={st.title}>Shared pool · {pool.name}</Text>
      <Body muted style={{ marginBottom: space.xs }}>{members.length ? `${members.join(', ')} share these days.` : 'No type uses this pool yet.'}</Body>
      {canEdit ? (
        <>
          <Field label="Days per year" value={quota} onChangeText={setQuota} keyboardType="decimal-pad" />
          {msg ? <Body style={{ color: msg === 'Saved.' ? tints.success.fg : tints.danger.fg }}>{msg}</Body> : null}
          <Button label="Save pool" onPress={submit} loading={save.isPending} />
        </>
      ) : <Body>{pool.yearly_quota} days per year</Body>}
    </Card>
  );
}

function TypeCard({ type, pool, canEdit, onDone }: { type?: LeaveType; pool: string | null; canEdit: boolean; onDone?: () => void }) {
  const save = useSaveLeaveType();
  const del = useDeleteLeaveType();
  const [name, setName] = useState(type?.name ?? '');
  const [pooled, setPooled] = useState(type ? type.pool != null : false);
  const [quota, setQuota] = useState(String(type?.yearly_quota ?? 0));
  const [isPrivate, setIsPrivate] = useState(type?.is_private ?? false);
  const [msg, setMsg] = useState('');

  if (!canEdit && type) {
    return (
      <Card>
        <Text style={st.title}>{type.name}</Text>
        <Body muted>{type.pool ? `Shares the ${type.pool} pool` : `${type.yearly_quota} days per year`}{type.is_private ? ' · private' : ''}</Body>
      </Card>
    );
  }

  const submit = () => {
    const n = Number(quota);
    if (!name.trim()) return setMsg('Give the leave type a name.');
    if (!pooled && (!Number.isFinite(n) || n < 0 || n > 365)) return setMsg('Enter days between 0 and 365.');
    save.mutate(
      { id: type?.id, name: name.trim(), pool: pooled ? pool : null, yearly_quota: pooled ? (type?.yearly_quota ?? 0) : n, is_private: isPrivate },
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

const st = {
  title: { fontFamily: fonts.strong, fontSize: 16, color: colors.navy, marginBottom: space.xs },
  switchRow: { flexDirection: 'row' as const, alignItems: 'center' as const, gap: space.sm, marginBottom: space.sm },
};
