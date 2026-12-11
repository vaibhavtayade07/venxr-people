import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Alert, Platform } from 'react-native';

// The folder the person picked this session (Android asks once; the system picker opens on Downloads).
let folder: Directory | null = null;

// Saves a CSV on the phone first, then offers to share it. On Android the file goes into a folder the
// person picks (Downloads by default); iOS has no shared Downloads folder, so its share sheet's
// "Save to Files" is the save step there.
export async function saveCsv(name: string, csv: string, title: string): Promise<void> {
  const cached = new File(Paths.cache, name);
  cached.create({ overwrite: true });
  await cached.write(csv);
  if (Platform.OS !== 'android') {
    await Sharing.shareAsync(cached.uri, { mimeType: 'text/csv', dialogTitle: title, UTI: 'public.comma-separated-values-text' });
    return;
  }

  let saved: File;
  try {
    saved = await writeInto(folder ?? (folder = await Directory.pickDirectoryAsync()), name, csv);
  } catch (e) {
    if (isCancel(e)) return;
    // The remembered folder may have lost its permission: ask again once.
    folder = null;
    try {
      saved = await writeInto(folder = await Directory.pickDirectoryAsync(), name, csv);
    } catch (e2) {
      if (isCancel(e2)) return;
      throw e2;
    }
  }
  Alert.alert('Saved', `${saved.name} is in ${folder.name || 'the folder you picked'}.`, [
    { text: 'Done', style: 'cancel' },
    { text: 'Share', onPress: () => { Sharing.shareAsync(cached.uri, { mimeType: 'text/csv', dialogTitle: title }).catch(() => {}); } },
  ]);
}

async function writeInto(dir: Directory, name: string, csv: string): Promise<File> {
  const f = dir.createFile(name, 'text/csv');
  await f.write(csv);
  return f;
}

const isCancel = (e: unknown) => /cancel/i.test(String((e as Error)?.message ?? e));
