import { router } from 'expo-router';
import { Image, StyleSheet, Text, View } from 'react-native';

import { dateLabel, initials } from '../lib/format';
import { useEmployee, useEmployeeBadges } from '../lib/queries';
import type { Employee } from '../lib/types';
import { colors, fonts, space } from '../theme';
import { BadgeIcon } from './BadgeIcon';
import { Body, Card, H2, Row } from './ui';

const ROLE = { super_admin: 'Super-admin', admin: 'Admin (HR)', manager: 'Manager', employee: 'Employee' } as const;

export function ProfileView({ employee: e }: { employee: Employee }) {
  const manager = useEmployee(e.manager_id);
  const badges = useEmployeeBadges(e.id);
  return (
    <>
    <Card>
      <View style={st.top}>
        {e.photo_url ? <Image source={{ uri: e.photo_url }} style={st.avatar} accessibilityIgnoresInvertColors /> : (
          <View style={[st.avatar, st.initials]}><Text style={st.initialsText}>{initials(e.full_name)}</Text></View>
        )}
        <Text style={st.name}>{e.full_name}</Text>
        <Body muted>{[e.designation, e.department].filter(Boolean).join(' · ')}</Body>
      </View>
      <Row><Body muted>Email</Body><Body>{e.email}</Body></Row>
      <Row onPress={e.manager_id ? () => router.push(`/profile/${e.manager_id}`) : undefined}>
        <Body muted>Manager</Body>
        <Body style={e.manager_id ? { color: colors.navy, fontFamily: fonts.button } : undefined}>
          {e.manager_id ? manager.data?.full_name ?? '…' : '—'}
        </Body>
      </Row>
      <Row><Body muted>Joined</Body><Body>{e.joined_on ? `${dateLabel(e.joined_on)} ${e.joined_on.slice(0, 4)}` : '—'}</Body></Row>
      <Row style={{ borderBottomWidth: 0 }}><Body muted>Role</Body><Body>{ROLE[e.role]}</Body></Row>
    </Card>
    {!!badges.data?.length && (
      <Card>
        <H2>Badges ({badges.data.length})</H2>
        {badges.data.map((a) => (
          <View key={a.id} style={st.badge}>
            <BadgeIcon icon={a.badge?.icon ?? 'award'} size={36} />
            <View style={{ flex: 1 }}>
              <Body style={{ fontFamily: fonts.button, color: colors.navy }}>{a.badge?.name}</Body>
              <Body muted>“{a.citation}” · {a.giver?.full_name}</Body>
            </View>
          </View>
        ))}
      </Card>
    )}
    </>
  );
}

const st = StyleSheet.create({
  top: { alignItems: 'center', marginBottom: space.sm },
  avatar: { width: 88, height: 88, borderRadius: 44, marginBottom: space.xs },
  initials: { backgroundColor: colors.navy, alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontFamily: fonts.heading, fontSize: 30, color: colors.sky },
  name: { fontFamily: fonts.heading, fontSize: 22, color: colors.navy },
  badge: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: 8 },
});
