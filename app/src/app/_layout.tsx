import { PlusJakartaSans_500Medium, PlusJakartaSans_700Bold } from '@expo-google-fonts/plus-jakarta-sans';
import { Poppins_400Regular, Poppins_700Bold } from '@expo-google-fonts/poppins';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { AuthProvider, useAuth } from '../lib/auth';
import { colors, fonts } from '../theme';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30000 } },
});

// Refetch on app focus (react-query has no window focus on native).
AppState.addEventListener('change', (s) => focusManager.setFocused(s === 'active'));

function Gate() {
  const { ready, me } = useAuth();

  useEffect(() => {
    if (ready) SplashScreen.hideAsync();
  }, [ready]);

  if (!ready) return null;
  const signedIn = Boolean(me);

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.navy,
        headerTitleStyle: { fontFamily: fonts.subheading },
        headerStyle: { backgroundColor: colors.bg },
        headerShadowVisible: false,
      }}
    >
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="verify" />
      </Stack.Protected>
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="consent" options={{ presentation: 'modal', headerShown: true, title: 'Location consent' }} />
        <Stack.Screen name="notifications" options={{ headerShown: true, title: 'Notifications' }} />
        <Stack.Screen name="request/new" options={{ headerShown: true, title: 'New request' }} />
        <Stack.Screen name="request/[id]" options={{ headerShown: true, title: 'Request' }} />
        <Stack.Screen name="team/attendance" options={{ headerShown: true, title: 'Team attendance' }} />
        <Stack.Screen name="profile/[id]" options={{ headerShown: true, title: 'Profile' }} />
        <Stack.Screen name="badge/give" options={{ headerShown: true, title: 'Recognise a colleague' }} />
        <Stack.Screen name="badge/manage" options={{ headerShown: true, title: 'Manage badges' }} />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_500Medium,
    PlusJakartaSans_700Bold,
    Poppins_400Regular,
    Poppins_700Bold,
  });

  // Fall back to system fonts if loading fails rather than blocking the app.
  if (!fontsLoaded && !fontError) return null;

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <StatusBar style="dark" />
        <Gate />
      </AuthProvider>
    </QueryClientProvider>
  );
}
