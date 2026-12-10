import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { BADGE_ICON_NAMES, BadgeIcon } from '../../components/BadgeIcon';
import { Body, Button, Card, Empty, ErrorText, Field, H2, Label, Loading, Screen } from '../../components/ui';
import { useBadges, useCreateBadge } from '../../lib/queries';
import { errorMessage } from '../../lib/supabase';
import type { BadgeIconName } from '../../lib/types';
import { colors, fonts, space } from '../../theme';

// HR only. The Badges tab shows the entry button to admins; the database (RLS badges_write) enforces it.
export default function ManageBadges() {
  const badges = useBadges();
  const create = useCreateBadge();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState<BadgeIconName>('award');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setError(null);
    if (!name.trim()) return setError('Please name the badge.');
    try {
      await create.mutateAsync({ name: name.trim(), icon, description: description.trim() });
      setName(''); setDescription(''); setIcon('award');
    } catch (e) {
      const msg = errorMessage(e);
      setError(/duplicate key/i.test(msg) ? 'A badge with this name already exists.' : msg);
    }
  }

  return (
    <Screen>
      <Card>
        <H2>New badge</H2>
        <Field label="Name" value={name} onChangeText={setName} maxLength={40} placeholder="Customer Champion" />
        <Label>Icon</Label>
        <View style={st.icons}>
          {BADGE_ICON_NAMES.map((n) => (
            <Pressable key={n} onPress={() => setIcon(n)} accessibilityRole="radio" accessibilityLabel={n}
              accessibilityState={{ selected: icon === n }} style={[st.icon, icon === n && st.on]}>
              <BadgeIcon icon={n} size={40} />
            </Pressable>
          ))}
        </View>
        <Field label="Description" value={description} onChangeText={setDescription} multiline maxLength={200}
          placeholder="What earns this badge" />
        <ErrorText>{error}</ErrorText>
        <Button label="Add badge" onPress={submit} loading={create.isPending} />
      </Card>

      <Card>
        <H2>Current badges</H2>
        {badges.isLoading ? <Loading /> : !badges.data?.length ? <Empty text="No badges yet." /> :
          badges.data.map((b) => (
            <View key={b.id} style={st.row}>
              <BadgeIcon icon={b.icon} size={36} />
              <View style={{ flex: 1 }}>
                <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{b.name}</Body>
                {b.description ? <Body muted>{b.description}</Body> : null}
              </View>
            </View>
          ))}
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, marginBottom: space.sm },
  icon: { padding: 4, borderRadius: 28 },
  on: { backgroundColor: colors.periwinkle },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.lavender },
});
