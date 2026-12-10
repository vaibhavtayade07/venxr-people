import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';

export type Fix = { lat: number; lng: number; accuracy: number | null; mocked: boolean };

export class LocationError extends Error {
  constructor(message: string, readonly canOpenSettings = false) {
    super(message);
  }
}

// One high-accuracy fix, only when the user taps Check in / Check out (PRD M1-3, M1-9).
export async function getFix(): Promise<Fix> {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') {
    throw new LocationError('Check-in needs your location. Allow location for Venxr People in Settings.', true);
  }
  if (!(await Location.hasServicesEnabledAsync())) {
    if (Platform.OS === 'android') {
      try {
        await Location.enableNetworkProviderAsync();
      } catch {
        throw new LocationError('Please turn on location services and try again.');
      }
    } else {
      throw new LocationError('Please turn on location services and try again.', true);
    }
  }

  const pos = await Promise.race([
    Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest }),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new LocationError('Could not get your location. Move near a window and try again.')), 15000),
    ),
  ]);

  const accuracy = pos.coords.accuracy ?? null;
  if (accuracy !== null && accuracy > 200) {
    throw new LocationError(`Location is not precise enough (±${Math.round(accuracy)} m). Move near a window and try again.`);
  }
  return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy, mocked: pos.mocked ?? false };
}

export function openSettings() {
  Linking.openSettings();
}
