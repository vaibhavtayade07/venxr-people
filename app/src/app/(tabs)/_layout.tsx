import { Tabs } from 'expo-router';
import { Award, CalendarDays, House, User, Users } from 'lucide-react-native';

import { useMe } from '../../lib/auth';
import { useHasReports } from '../../lib/queries';
import { colors, fonts } from '../../theme';

export default function TabsLayout() {
  const me = useMe();
  const { data: hasReports } = useHasReports();
  // Cosmetic only: the server still checks every team query (RLS + RPC).
  const showTeam = me.role === 'admin' || me.role === 'super_admin' || Boolean(hasReports);

  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.navy,
        tabBarInactiveTintColor: colors.muted,
        tabBarLabelStyle: { fontFamily: fonts.subheading, fontSize: 12 },
        tabBarStyle: { backgroundColor: colors.white, borderTopColor: colors.lavender },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: ({ color }) => <House color={color} size={24} strokeWidth={2} /> }} />
      <Tabs.Screen name="requests" options={{ title: 'Requests', tabBarIcon: ({ color }) => <CalendarDays color={color} size={24} strokeWidth={2} /> }} />
      <Tabs.Screen name="team" options={{ title: 'Team', href: showTeam ? undefined : null, tabBarIcon: ({ color }) => <Users color={color} size={24} strokeWidth={2} /> }} />
      <Tabs.Screen name="badges" options={{ title: 'Badges', tabBarIcon: ({ color }) => <Award color={color} size={24} strokeWidth={2} /> }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: ({ color }) => <User color={color} size={24} strokeWidth={2} /> }} />
    </Tabs>
  );
}
