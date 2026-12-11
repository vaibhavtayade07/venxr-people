import { Image, type ImageStyle, type StyleProp, Text, type TextStyle, View, type ViewStyle } from 'react-native';

import { initials } from '../lib/format';
import { useAvatars } from '../lib/queries';

// A person's profile photo (0016) where they have one, else their initials. Callers pass their existing
// avatar styles, so the size and colours stay as each screen designed them.
export function Avatar({ id, name, style, textStyle }: {
  id: string | null | undefined; name: string; style: StyleProp<ViewStyle>; textStyle: StyleProp<TextStyle>;
}) {
  const uri = useAvatars().data?.get(id ?? '');
  if (uri) return <Image source={{ uri }} style={style as StyleProp<ImageStyle>} accessibilityIgnoresInvertColors />;
  return <View style={style}><Text style={textStyle}>{initials(name)}</Text></View>;
}
