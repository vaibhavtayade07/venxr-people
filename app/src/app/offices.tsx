import { Stack } from 'expo-router';
import { useState } from 'react';
import { Alert, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, H2, Hero, Loading, Screen } from '../components/ui';
import { useMe } from '../lib/auth';
import { coordsFromMapsLink } from '../lib/mapsLink';
import { useDeleteOffice, useOffices, useSaveOffice } from '../lib/queries';
import { errorMessage } from '../lib/supabase';
import type { Office } from '../lib/types';
import { colors, fonts, space, tints } from '../theme';

// M1.1: the super-admin sets office locations and their square check-in area. RLS offices_write (0002) allows
// only super_admin. The square is centred on the pin; radius_m stores half its side (0025), so the side is 40–4000 m. No location is read
// here: the admin pastes a Google Maps share link (lib/mapsLink), or types the coordinates.
export default function Offices() {
  const me = useMe();
  const q = useOffices();
  const [adding, setAdding] = useState(false);
  const canEdit = me.role === 'super_admin';

  return (
    <Screen refreshing={q.isRefetching} onRefresh={q.refetch} hero={<Hero underHeader eyebrow="Attendance" title="Office locations" />}>
      <Stack.Screen options={{ title: '' }} />
      <Body muted style={{ marginBottom: space.sm }}>
        People can check in inside the square around any office (plus up to 50 m for GPS accuracy). Check-out works anywhere.
        {canEdit ? ' To set a location: in Google Maps open the office, tap Share, Copy link, and paste it below.' : ' Only the super-admin can change these.'}
      </Body>
      {q.isLoading ? <Loading /> : q.error ? <ErrorText>{errorMessage(q.error)}</ErrorText> : (
        (q.data ?? []).map((o) => <OfficeCard key={o.id} office={o} canEdit={canEdit} canDelete={(q.data ?? []).length > 1} />)
      )}
      {canEdit && (adding
        ? <OfficeCard canEdit canDelete={false} onDone={() => setAdding(false)} />
        : <Button label="Add an office" variant="secondary" onPress={() => setAdding(true)} />)}
      <View style={{ height: 24 }} />
    </Screen>
  );
}

function OfficeCard({ office, canEdit, canDelete, onDone }: { office?: Office; canEdit: boolean; canDelete: boolean; onDone?: () => void }) {
  const save = useSaveOffice();
  const del = useDeleteOffice();
  const [name, setName] = useState(office?.name ?? '');
  const [lat, setLat] = useState(office ? String(office.lat) : '');
  const [lng, setLng] = useState(office ? String(office.lng) : '');
  const [side, setSide] = useState(String((office?.radius_m ?? 150) * 2));
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [link, setLink] = useState('');
  const [finding, setFinding] = useState(false);
  const [found, setFound] = useState('');

  const useLink = async () => {
    setError(''); setFound(''); setFinding(true);
    try {
      const c = await coordsFromMapsLink(link);
      setLat(c.lat.toFixed(6)); setLng(c.lng.toFixed(6)); setSaved(false);
      setFound(`Found ${c.lat.toFixed(5)}, ${c.lng.toFixed(5)}. Tap ${office ? 'Save changes' : 'Add office'} to keep it.`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setFinding(false);
    }
  };

  // Accept "18.5639, 73.7783" pasted into the latitude box, as Google Maps copies it.
  const onLat = (v: string) => {
    const m = v.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/);
    if (m) { setLat(m[1]); setLng(m[2]); } else setLat(v);
    setSaved(false);
  };

  const submit = () => {
    const sideM = Math.round(Number(side));
    const v = { name: name.trim(), lat: Number(lat), lng: Number(lng), radius_m: Math.round(sideM / 2) };
    if (!v.name) return setError('Give the office a name.');
    if (!lat.trim() || !Number.isFinite(v.lat) || Math.abs(v.lat) > 90) return setError('Latitude must be a number between -90 and 90.');
    if (!lng.trim() || !Number.isFinite(v.lng) || Math.abs(v.lng) > 180) return setError('Longitude must be a number between -180 and 180.');
    if (!Number.isFinite(sideM) || sideM < 40 || sideM > 4000) return setError('Square size must be between 40 and 4000 metres.');
    setError('');
    save.mutate({ id: office?.id, ...v }, {
      onSuccess: () => { setSaved(true); onDone?.(); },
      onError: (e) => setError(errorMessage(e)),
    });
  };

  const remove = () => Alert.alert('Delete office?', `${office!.name} will no longer allow check-in.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Delete', style: 'destructive', onPress: () => del.mutate(office!.id, { onError: (e) => setError(errorMessage(e)) }) },
  ]);

  if (!canEdit && office) {
    return (
      <Card>
        <H2>{office.name}</H2>
        <Body muted>{office.lat.toFixed(5)}, {office.lng.toFixed(5)} · square {office.radius_m * 2} × {office.radius_m * 2} m</Body>
      </Card>
    );
  }
  return (
    <Card>
      <Text style={{ fontFamily: fonts.strong, fontSize: 16, color: colors.navy, marginBottom: space.xs }}>{office ? office.name : 'New office'}</Text>
      <Field label="Name" value={name} onChangeText={(v) => { setName(v); setSaved(false); }} placeholder="Venxr Pune" />
      <Field label="Google Maps link" value={link} onChangeText={setLink} placeholder="https://maps.app.goo.gl/…" autoCapitalize="none" autoCorrect={false} />
      <Button label="Use this link" variant="secondary" onPress={useLink} loading={finding} disabled={!link.trim()} />
      {found ? <Body style={{ color: tints.success.fg, marginTop: space.xs }}>{found}</Body> : null}
      <Body muted style={{ marginTop: space.sm, marginBottom: space.xs }}>Or type the coordinates:</Body>
      <Field label="Latitude (or paste “lat, lng”)" value={lat} onChangeText={onLat} keyboardType="numbers-and-punctuation" placeholder="18.56390" />
      <Field label="Longitude" value={lng} onChangeText={(v) => { setLng(v); setSaved(false); }} keyboardType="numbers-and-punctuation" placeholder="73.77830" />
      <Field label="Check-in square, side length (metres, 40–4000)" value={side} onChangeText={(v) => { setSide(v); setSaved(false); }} keyboardType="number-pad" />
      <Body muted style={{ fontSize: 13, marginTop: -4, marginBottom: space.xs }}>
        {Number(side) > 0 ? `A ${Math.round(Number(side))} × ${Math.round(Number(side))} m square, centred on the pin, edges north–south and east–west.` : ' '}
      </Body>
      <ErrorText>{error}</ErrorText>
      {saved && <Body style={{ color: tints.success.fg, marginBottom: space.xs }}>Saved.</Body>}
      <View style={{ gap: space.xs }}>
        <Button label={office ? 'Save changes' : 'Add office'} onPress={submit} loading={save.isPending} />
        {office && canDelete && <Button label="Delete office" variant="secondary" color={tints.danger.fg} onPress={remove} loading={del.isPending} />}
        {!office && onDone && <Button label="Cancel" variant="secondary" onPress={onDone} />}
      </View>
    </Card>
  );
}
