import { PlusJakartaSans_700Bold, PlusJakartaSans_800ExtraBold } from '@expo-google-fonts/plus-jakarta-sans';
import { Poppins_400Regular, Poppins_500Medium, Poppins_600SemiBold } from '@expo-google-fonts/poppins';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { AuthProvider, useAuth } from '../lib/auth';
import { usePush } from '../lib/push';
import { colors, fonts } from '../theme';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
});

// Refetch on app focus (react-query has no window focus on native).
AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));

function Gate() {
  const { ready, me } = useAuth();
  usePush(me?.id);

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  const signedIn = Boolean(me);
  const mustChange = Boolean(me?.must_change_password);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        // Navy top bar with white title, as in the design's inner screens.
        headerTintColor: colors.white,
        headerTitleStyle: { fontFamily: fonts.display, fontSize: 20 },
        headerStyle: { backgroundColor: colors.navy },
        headerShadowVisible: false,
      }}
    >
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="verify" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && mustChange}>
        <Stack.Screen name="set-password" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !mustChange}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="consent" options={{ presentation: 'modal', headerShown: true, title: 'Location consent' }} />
        <Stack.Screen name="notifications" options={{ headerShown: true, title: 'Notifications' }} />
        <Stack.Screen name="request/new" options={{ headerShown: true, title: 'New request' }} />
        <Stack.Screen name="request/[id]" options={{ headerShown: true, title: 'Request' }} />
        <Stack.Screen name="team/attendance" options={{ headerShown: true, title: 'Team attendance' }} />
        <Stack.Screen name="attendance/regularise" options={{ headerShown: true, title: 'Fix missed check-out' }} />
        <Stack.Screen name="badges" options={{ headerShown: true, title: 'Badges' }} />
        <Stack.Screen name="holidays" options={{ headerShown: true, title: 'Holidays' }} />
        <Stack.Screen name="policy-bot" options={{ headerShown: true, title: 'Pipo · HR policy help' }} />
        <Stack.Screen name="policies" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="org" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="offices" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="policy-edit" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="audit" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="profile-changes" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="leave-types" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="policy/[slug]" options={{ headerShown: true, title: '' }} />
        <Stack.Screen name="expense/new" options={{ headerShown: true, title: 'New expense' }} />
        <Stack.Screen name="expense/[id]" options={{ headerShown: true, title: 'Claim' }} />
        <Stack.Screen name="finance" options={{ headerShown: true, title: 'Finance desk' }} />
        <Stack.Screen name="goals" options={{ headerShown: true, title: 'Goals' }} />
        <Stack.Screen name="appraisals" options={{ headerShown: true, title: 'Performance' }} />
        <Stack.Screen name="appraisal/[id]" options={{ headerShown: true, title: 'Appraisal' }} />
        <Stack.Screen name="checkins" options={{ headerShown: true, title: '1:1 check-ins' }} />
        <Stack.Screen name="feedback" options={{ headerShown: true, title: 'Feedback' }} />
        <Stack.Screen name="calibration" options={{ headerShown: true, title: 'Calibration' }} />
        <Stack.Screen name="team-goals" options={{ headerShown: true, title: 'Team goals' }} />
        <Stack.Screen name="profile/[id]" options={{ headerShown: true, title: 'Profile' }} />
        <Stack.Screen name="badge/give" options={{ headerShown: true, title: 'Recognise a colleague' }} />
        <Stack.Screen name="badge/manage" options={{ headerShown: true, title: 'Manage badges' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
  });

  // Fall back to system fonts if loading fails rather than blocking the app.
  if (!fontsLoaded && !fontError) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        {/* Every screen starts with a navy band, so light status-bar text. */}
        <StatusBar style="light" />
        <Gate />
      </AuthProvider>
    </QueryClientProvider>
  );
}
