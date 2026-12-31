import { Alert } from '@/alert';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Platform } from 'react-native';

import { create } from 'zustand';

/**
 * Face photos, kept apart from the ladder data so saving a point never rewrites pictures.
 * Each photo is a small square JPEG (256 px) held as text, which also fits in the shared database.
 */
const KEY = 'padel-ladder/photo/';

export const usePhotos = create<{ map: Record<string, string> }>(() => ({ map: {} }));
export const usePhoto = (playerId: string | undefined): string | undefined => usePhotos((s) => (playerId ? s.map[playerId] : undefined));
export const setAllPhotos = (map: Record<string, string>): void => usePhotos.setState({ map });
export const setOnePhoto = (playerId: string, dataUri: string | null): void =>
  usePhotos.setState((s) => {
    const map = { ...s.map };
    if (dataUri) map[playerId] = dataUri; else delete map[playerId];
    return { map };
  });

/** Photos of a ladder that lives on this phone only. */
export async function loadLocalPhotos(playerIds: string[]): Promise<void> {
  const map: Record<string, string> = {};
  try {
    const rows = await AsyncStorage.multiGet(playerIds.map((id) => KEY + id));
    for (const [key, value] of rows) if (value) map[key.slice(KEY.length)] = value;
  } catch {
    // No photos is fine.
  }
  setAllPhotos(map);
}
export async function saveLocalPhoto(playerId: string, dataUri: string | null): Promise<void> {
  setOnePhoto(playerId, dataUri);
  if (dataUri) await AsyncStorage.setItem(KEY + playerId, dataUri);
  else await AsyncStorage.removeItem(KEY + playerId);
}

/** Let the user take or choose a square face photo. Returns it as a small data URI, or null when cancelled. */
export async function pickPhoto(from: 'camera' | 'library'): Promise<string | null> {
  const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], shape: 'oval', quality: 0.9 };
  try {
    if (from === 'camera' && Platform.OS !== 'web') {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('Camera is off', 'Allow the camera for Padel Elregala in the phone settings, or choose a photo from the gallery.');
        return null;
      }
    }
    const result =
      from === 'camera' ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
    if (result.canceled || !result.assets?.length) return null;
    const image = await ImageManipulator.manipulate(result.assets[0].uri).resize({ width: 256, height: 256 }).renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.7, base64: true });
    if (!saved.base64) throw new Error('The photo could not be read.');
    return `data:image/jpeg;base64,${saved.base64}`;
  } catch (error) {
    Alert.alert('Photo not saved', error instanceof Error ? error.message : 'Something went wrong. Try again.');
    return null;
  }
}
