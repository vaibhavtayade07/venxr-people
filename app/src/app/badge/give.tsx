import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BadgeIcon } from '../../components/BadgeIcon';
import { Body, Button, Card, Empty, ErrorText, Field, Label, Loading, Screen } from '../../components/ui';
import { useMe } from '../../lib/auth';
import { useAwardBadge, useBadges, useCanAward, useDirectory } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import { colors, fonts, space } from '../../theme';

export default function GiveBadge() {
  const me = useMe();
  const people = useDirectory();
  const badges = useBadges();
  const canAward = useCanAward();
  const award = useAwardBadge();

  const [search, setSearch] = useState('');
  const [personId, setPersonId] = useState<string | null>(null);
  const [badgeId, setBadgeId] = useState<string | null>(null);
  const [citation, setCitation] = useState('');
  const [error, setError] = useState<string | null>(null);

  const direct = canAward.data === true;
  const q = search.trim().toLowerCase();
  const matches = (people.data ?? []).filter((p) => p.id !== me.id && (!q || p.full_name.toLowerCase().includes(q)));
  const person = people.data?.find((p) => p.id === personId);

  async function submit() {
    setError(null);
    if (!personId) return setError('Please choose a colleague.');
    if (!badgeId) return setError('Please choose a badge.');
    if (!citation.trim()) return setError('Please write why they earned it.');
    try {
      await award.mutateAsync({ badgeId, employeeId: personId, citation: citation.trim() });
      router.back();
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <Screen>
      <Card>
        <Label>Who</Label>
        {person ? (
          <Pressable onPress={() => setPersonId(null)} accessibilityRole="button" accessibilityHint="Choose someone else" style={[st.option, st.on]}>
            <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{person.full_name}</Body>
            <Body muted>Change</Body>
          </Pressable>
        ) : (
          <>
            <Field label="Search people" value={search} onChangeText={setSearch} placeholder="Type a name" autoCapitalize="words" />
            {people.isLoading ? <Loading /> : !matches.length ? <Empty text="No one matches." /> :
              matches.slice(0, 8).map((p) => (
                <Pressable key={p.id} onPress={() => setPersonId(p.id)} accessibilityRole="button" style={st.option}>
                  <Body style={{ color: colors.navy }}>{p.full_name}</Body>
                  <Body muted>{[p.designation, p.department].filter(Boolean).join(' · ')}</Body>
                </Pressable>
              ))}
          </>
        )}

        <Label>Badge</Label>
        {badges.isLoading ? <Loading /> : !badges.data?.length ? <Empty text="HR has not created any badges yet." /> :
          badges.data.map((b) => (
            <Pressable key={b.id} onPress={() => setBadgeId(b.id)} accessibilityRole="radio" accessibilityState={{ selected: badgeId === b.id }}
              style={[st.badge, badgeId === b.id && st.on]}>
              <BadgeIcon icon={b.icon} size={36} />
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{b.name}</Body>
                {b.description ? <Body muted>{b.description}</Body> : null}
              </View>
            </Pressable>
          ))}

        <View style={{ height: space.sm }} />
        <Field label="Why they earned it" value={citation} onChangeText={setCitation} multiline maxLength={300}
          placeholder="Shipped the client report two days early" />
        {!direct && <Body muted>Your nomination goes to their manager for approval.</Body>}
        <ErrorText>{error}</ErrorText>
        <View style={{ height: space.xs }} />
        <Button label={direct ? 'Give badge' : 'Nominate'} onPress={submit} loading={award.isPending} />
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  option: { paddingVertical: 10, paddingHorizontal: space.xs, borderRadius: 12, marginBottom: 4, flexDirection: 'row', justifyContent: 'space-between', gap: space.xs },
  badge: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.xs, borderRadius: 12, marginBottom: 4 },
  on: { backgroundColor: colors.periwinkle },
});
