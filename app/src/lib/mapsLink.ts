// Office coordinates from a pasted Google Maps link or "lat, lng" text, so the super-admin never types numbers.
// No device location is read (CLAUDE.md: location only at check-in and check-out).

const NUM = '(-?\\d{1,3}(?:\\.\\d+)?)';
const PATTERNS = [
  new RegExp(`!3d${NUM}!4d${NUM}`), // the place's own pin in /maps/place/... links
  new RegExp(`@${NUM},${NUM}`), // map centre
  new RegExp(`[?&](?:q|query|ll|destination|center)=${NUM}(?:,|%2C)\\s*${NUM}`, 'i'),
  new RegExp(`^\\s*${NUM}\\s*,\\s*${NUM}\\s*$`), // "18.5639, 73.7783" as Maps copies it
];

export function parseCoords(text: string): { lat: number; lng: number } | null {
  for (const p of PATTERNS) {
    const m = text.match(p);
    if (!m) continue;
    const lat = Number(m[1]);
    const lng = Number(m[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

// Short share links (maps.app.goo.gl, goo.gl/maps) carry no numbers: follow the redirect and read the final URL.
export async function coordsFromMapsLink(text: string): Promise<{ lat: number; lng: number }> {
  const direct = parseCoords(text);
  if (direct) return direct;
  const url = text.match(/https?:\/\/\S+/)?.[0];
  if (!url) throw new Error('Paste a Google Maps link, or the coordinates like "18.5639, 73.7783".');
  const res = await fetch(url);
  const found = parseCoords(safeDecode(res.url)) ?? parseCoords(safeDecode(await res.text()));
  if (!found) throw new Error('Could not find the location in that link. In Google Maps, open the office, tap Share, then Copy link.');
  return found;
}

// The page text can hold a stray "%" that decodeURIComponent rejects ("URI malformed"): keep the raw text then.
function safeDecode(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}
