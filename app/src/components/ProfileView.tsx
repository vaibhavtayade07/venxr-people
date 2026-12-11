import { router } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';

import { dateLabel, initials } from '../lib/format';
import { photoUri, useEmployee, useEmployeeBadges } from '../lib/queries';
import type { Employee } from '../lib/types';
import { colors, fonts, radius, shadow, space } from '../theme';
import { BadgeIcon } from './BadgeIcon';
import { Hero, Section, s as ui } from './ui';

const ROLE = { super_admin: 'Super-admin', admin: 'Admin (HR)', manager: 'Manager', employee: 'Employee' } as const;

// Navy band with avatar and name (design: Profile). Pass as <Screen hero>; the details card overlaps it.
export function ProfileHero({ employee: e, right, underHeader }: { employee: Employee; right?: React.ReactNode; underHeader?: boolean }) {
  return (
    <Hero overlap underHeader={underHeader}>
      <View style={st.head}>
        {e.photo_url ? <Image source={{ uri: photoUri(e.photo_url)! }} style={st.avatar} accessibilityIgnoresInvertColors /> : (
          <View style={[st.avatar, st.initials]}><Text style={st.initialsText}>{initials(e.full_name)}</Text></View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={st.name} accessibilityRole="header">{e.full_name}</Text>
          <Text style={st.sub}>{[e.designation, e.department].filter(Boolean).join(' · ')}</Text>
        </View>
        {right}
      </View>
    </Hero>
  );
}

function Detail({ label, value, onPress, last }: { label: string; value: string; onPress?: () => void; last?: boolean }) {
  const row = (
    <View style={[st.row, last && { borderBottomWidth: 0 }]}>
      <Text style={st.rowL}>{label}</Text>
      <Text style={[st.rowV, onPress && { color: colors.link }]} numberOfLines={1}>{value}</Text>
    </View>
  );
  return onPress ? <Pressable onPress={onPress} accessibilityRole="link">{row}</Pressable> : row;
}

export function ProfileView({ employee: e }: { employee: Employee }) {
  const manager = useEmployee(e.manager_id);
  const badges = useEmployeeBadges(e.id);
  return (
    <>
      <View style={st.details}>
        <Detail label="Manager" value={e.manager_id ? manager.data?.full_name ?? '…' : '—'}
          onPress={e.manager_id ? () => router.push(`/profile/${e.manager_id}`) : undefined} />
        <Detail label="Department" value={e.department ?? '—'} />
        <Detail label="Joined" value={e.joined_on ? `${dateLabel(e.joined_on)} ${e.joined_on.slice(0, 4)}` : '—'} />
        <Detail label="Role" value={ROLE[e.role]} />
        <Detail label="Email" value={e.email} last />
      </View>
      {!!badges.data?.length && (
        <>
          <Section title={`Badges (${badges.data.length})`} />
          <View style={ui.card}>
            {badges.data.map((a, i) => (
              <View key={a.id} style={[st.badge, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
                <BadgeIcon icon={a.badge?.icon ?? 'award'} size={44} />
                <View style={{ flex: 1 }}>
                  <Text style={st.badgeName}>{a.badge?.name}</Text>
                  <Text style={st.badgeCite}>“{a.citation}”</Text>
                  <Text style={st.badgeFrom}>— {a.giver?.full_name}</Text>
                </View>
              </View>
            ))}
          </View>
        </>
      )}
    </>
  );
}

const st = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm, marginTop: space.xs },
  avatar: { width: 76, height: 76, borderRadius: 38, borderWidth: 4, borderColor: 'rgba(255,255,255,0.15)' },
  initials: { backgroundColor: colors.periwinkle, alignItems: 'center', justifyContent: 'center' },
  initialsText: { fontFamily: fonts.display, fontSize: 26, color: colors.navy },
  name: { fontFamily: fonts.display, fontSize: 24, color: colors.white },
  sub: { fontFamily: fonts.body, fontSize: 14, color: colors.sky },
  details: { marginTop: -76, backgroundColor: colors.white, borderRadius: radius.card, paddingHorizontal: 18, paddingVertical: 4, ...shadow.card, shadowOpacity: 0.08 },
  row: { flexDirection: 'row', justifyContent: 'space-between', gap: space.sm, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colors.divider },
  rowL: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  rowV: { flexShrink: 1, fontFamily: fonts.strong, fontSize: 14, color: colors.navy },
  badge: { flexDirection: 'row', alignItems: 'flex-start', gap: 14, paddingVertical: 10 },
  badgeName: { fontFamily: fonts.heading, fontSize: 15, color: colors.navy },
  badgeCite: { fontFamily: fonts.body, fontSize: 13, lineHeight: 19, color: colors.body2 },
  badgeFrom: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
});
