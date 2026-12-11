import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { supabase } from './supabase';
import type { Office } from './types';

// Auto check-out after 5 minutes outside the office square (M1.2, migration 0026).
// Android geofences are circles, so the circle inside the square (radius = half its side) is only a
// cheap trigger: while the phone is inside it no GPS runs. On leaving it, the phone sends a fix every
// minute and the server checks the real square and runs the 5-minute timer (report_location).
// Squares under 100 m half-side are too small for reliable OS geofences: those track all day instead.

const GEOFENCE_TASK = 'venxr-office-geofence';
const LOCATION_TASK = 'venxr-office-location';
const OFFICE_KEY = 'venxr.autoCheckout.office';
const MIN_GEOFENCE_M = 100;

type Stored = Pick<Office, 'id' | 'lat' | 'lng' | 'radius_m'>;

async function storedOffice(): Promise<Stored | null> {
  const raw = await AsyncStorage.getItem(OFFICE_KEY);
  return raw ? (JSON.parse(raw) as Stored) : null;
}

// Metres from the office pin; equirectangular is accurate to well under GPS error at these distances.
function metresFromPin(lat: number, lng: number, o: Stored) {
  const r = 6371000;
  const x = ((lng - o.lng) * Math.PI) / 180 * Math.cos((o.lat * Math.PI) / 180) * r;
  const y = ((lat - o.lat) * Math.PI) / 180 * r;
  return Math.hypot(x, y);
}

async function startUpdates() {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) return;
  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: 60000,
    distanceInterval: 0,
    deferredUpdatesInterval: 60000,
    pausesUpdatesAutomatically: false,
    showsBackgroundLocationIndicator: true,
    foregroundService: {
      notificationTitle: 'Venxr People',
      notificationBody: 'Checking your location. You are checked out after 5 minutes outside the office.',
      killServiceOnDestroy: false,
    },
  });
}

async function stopUpdates() {
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  }
}

// Exit wakes GPS; entry needs nothing, the next fix inside the circle stops GPS again.
TaskManager.defineTask<{ eventType: Location.GeofencingEventType }>(GEOFENCE_TASK, async ({ data, error }) => {
  if (error || !data) return;
  if (data.eventType === Location.GeofencingEventType.Exit) await startUpdates().catch(() => {});
});

TaskManager.defineTask<{ locations: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  const fix = data?.locations?.at(-1);
  if (error || !fix) return;
  const { data: status, error: rpcError } = await supabase.rpc('report_location', {
    p_lat: fix.coords.latitude,
    p_lng: fix.coords.longitude,
    p_accuracy_m: fix.coords.accuracy ?? null,
    p_mocked: fix.mocked ?? false,
  });
  if (rpcError) return; // offline or token issue: the next fix retries
  if (status === 'none' || status === 'checked_out') {
    await stopAutoCheckout();
    return;
  }
  // Stop GPS only when clearly inside the circle (fix error included), so the OS geofence also sees
  // the phone inside and fires an exit when it leaves.
  const office = await storedOffice();
  const margin = Math.min(fix.coords.accuracy ?? 50, 50);
  if (status === 'inside' && office && office.radius_m >= MIN_GEOFENCE_M &&
      metresFromPin(fix.coords.latitude, fix.coords.longitude, office) + margin < office.radius_m) {
    await stopUpdates();
  }
});

// Called while an office check-in is open. Does nothing without "Allow all the time" location, or if
// tracking already runs. Returns whether auto check-out is active.
export async function startAutoCheckout(office: Stored): Promise<boolean> {
  const bg = await Location.getBackgroundPermissionsAsync();
  if (!bg.granted) return false;
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK) || await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    return true;
  }
  await AsyncStorage.setItem(OFFICE_KEY, JSON.stringify(office));
  if (office.radius_m >= MIN_GEOFENCE_M) {
    await Location.startGeofencingAsync(GEOFENCE_TASK, [{
      identifier: office.id, latitude: office.lat, longitude: office.lng, radius: office.radius_m,
      notifyOnEnter: true, notifyOnExit: true,
    }]);
  }
  // One round of fixes now: the phone may already be outside the circle (a corner of the square).
  await startUpdates();
  return true;
}

export async function stopAutoCheckout() {
  await stopUpdates();
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK)) await Location.stopGeofencingAsync(GEOFENCE_TASK);
  await AsyncStorage.removeItem(OFFICE_KEY);
}
