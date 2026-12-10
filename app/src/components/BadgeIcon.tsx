import { Award, Heart, Lightbulb, Rocket, Star, Trophy, Users, Zap } from 'lucide-react-native';
import { View } from 'react-native';

import type { BadgeIconName } from '../lib/types';
import { tints } from '../theme';

// Same set as the CHECK constraint on badges.icon (0005_badges.sql).
export const BADGE_ICONS = { award: Award, star: Star, rocket: Rocket, heart: Heart, zap: Zap, trophy: Trophy, users: Users, lightbulb: Lightbulb };
export const BADGE_ICON_NAMES = Object.keys(BADGE_ICONS) as BadgeIconName[];

// Outlined violet icon on a lilac tile (lilac = badges and recognition, PRD §13).
export function BadgeIcon({ icon, size = 40 }: { icon: BadgeIconName; size?: number }) {
  const Icon = BADGE_ICONS[icon] ?? Award;
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.3, backgroundColor: tints.leave.bg, alignItems: 'center', justifyContent: 'center' }}>
      <Icon color={tints.leave.fg} size={size * 0.5} strokeWidth={2} />
    </View>
  );
}
