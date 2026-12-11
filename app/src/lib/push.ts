import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';

import { supabase } from './supabase';

// Phone pop-ups (0015): the app saves this phone's Expo push token; a trigger on `notifications` sends each
// new in-app notification to the person's phones through Expo's push service, even when the app is closed.

// While the app is open, still show the pop-up.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
});

let savedToken: string | null = null;

async function register(): Promise<void> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', { name: 'Venxr People', importance: Notifications.AndroidImportance.HIGH });
  }
  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return; // the person said no: in-app notifications still work
  const projectId = Constants.expoConfig?.extra?.eas?.projectId as string | undefined;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  const { error } = await supabase.rpc('save_push_token', { p_token: data });
  if (!error) savedToken = data;
}

// Call before signing out, so the next person on this phone does not get these pop-ups.
export async function forgetPushToken(): Promise<void> {
  if (!savedToken) return;
  await supabase.rpc('forget_push_token', { p_token: savedToken });
  savedToken = null;
}

// Signed in: register this phone once, and open the notification's screen when a pop-up is tapped.
export function usePush(employeeId: string | undefined) {
  const handled = useRef<string | null>(null);
  const response = Notifications.useLastNotificationResponse();

  useEffect(() => {
    if (!employeeId) return;
    register().catch((e) => console.warn('Push registration failed', e)); // e.g. no Firebase config in this build
  }, [employeeId]);

  useEffect(() => {
    if (!employeeId || !response) return;
    const id = response.notification.request.identifier;
    if (handled.current === id) return;
    handled.current = id;
    const link = response.notification.request.content.data?.link;
    if (typeof link === 'string' && link.startsWith('/')) router.push(link as never);
  }, [employeeId, response]);
}
