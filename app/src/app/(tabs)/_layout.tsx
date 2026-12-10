import { Tabs } from 'expo-router';
import { CalendarDays, CircleCheckBig, House, User, Users, type LucideIcon } from 'lucide-react-native';
import { View } from 'react-native';

import { useMe } from '../../lib/auth';
import { useHasReports, usePendingApprovals, usePendingExpenses, usePendingRegularisations } from '../../lib/queries';
import { colors, fonts, radius } from '../../theme';

// Design: active tab gets a lavender pill behind its icon.
const icon = (Icon: LucideIcon) => ({ focused }: { focused: boolean }) => (
  <View style={{ width: 56, height: 32, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: focused ? colors.lavender : 'transparent' }}>
    <Icon color={colors.navy} size={22} strokeWidth={2} />
  </View>
);

export default function TabsLayout() {
  const me = useMe();
  const { data: hasReports } = useHasReports();
  // Cosmetic only: the server still checks every team query (RLS + RPC).
  const showTeam = me.role === 'admin' || me.role === 'super_admin' || Boolean(hasReports);
  const toApprove = (usePendingApprovals().data?.length ?? 0) + (usePendingRegularisations().data?.length ?? 0)
    + (usePendingExpenses().data?.length ?? 0);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.navy,
        tabBarInactiveTintColor: colors.body2,
        tabBarLabelStyle: { fontFamily: fonts.subheading, fontSize: 12, marginTop: 4 },
        tabBarStyle: { backgroundColor: colors.white, borderTopColor: colors.line, paddingTop: 6 },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon(House) }} />
      <Tabs.Screen name="requests" options={{ title: 'Requests', tabBarIcon: icon(CalendarDays) }} />
      <Tabs.Screen name="team" options={{ title: 'Team', href: showTeam ? undefined : null, tabBarIcon: icon(Users) }} />
      <Tabs.Screen name="approve" options={{
        title: 'Approve', href: showTeam ? undefined : null, tabBarIcon: icon(CircleCheckBig),
        tabBarBadge: showTeam && toApprove ? toApprove : undefined, tabBarBadgeStyle: { backgroundColor: colors.coral, fontFamily: fonts.strong },
      }} />
      <Tabs.Screen name="profile" options={{ title: 'Me', tabBarIcon: icon(User) }} />
    </Tabs>
  );
}
