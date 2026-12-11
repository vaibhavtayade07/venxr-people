// Venxr theme tokens (PRD §13, refreshed to the PM's "Venxr People app screens — refreshed" design, Dec 2026).
// Use these everywhere; no hard-coded colours or spacing.
export const colors = {
  navy: '#06064A', // primary buttons, top bars, headings, icons
  bg: '#F6F7FC', // app background
  sky: '#8EC3FF', // accents and text on navy — never as text on white
  peach: '#FFB59E', // highlight word / accents on navy
  graphite: '#0E0E3D', // body text (ink)
  body2: '#3B3F5C', // secondary body text
  lavender: '#E3E8FF', // ring tracks, selected tab pill, segmented background
  periwinkle: '#C9D6FB', // input borders, dashed outlines
  line: '#E3E7F6', // card borders
  divider: '#EEF1FA', // row dividers inside cards
  link: '#3B3BB0', // text links ("View all")
  emerald: '#12B981', // success dot
  coral: '#FF6B4A', // count badges, unread dot
  amber: '#F59E0B', // warning dot
  sunflower: '#FFD23F', // Pipo, the yellow bird (policy assistant), on navy only
  lilac: '#EDE7FF', // badges and recognition (background)
  lilacDot: '#C4B5FD', // leave dot on navy
  white: '#FFFFFF',
  muted: '#5B5F7A', // secondary text (>= 4.5:1 on white)
  placeholder: '#6B7088', // input placeholders
  grey: '#9AA0BC', // chevrons, cancelled
  danger: '#B3261E', // error text
  onNavyMuted: '#B9C6F5', // secondary text on navy
} as const;

// Status and category tints: soft background + readable foreground (navy-family text, never white on pastel).
export const tints = {
  success: { bg: '#DCF7EC', fg: '#067A55' },
  warning: { bg: '#FFF1D6', fg: '#7A4500' },
  danger: { bg: '#FFE6DC', fg: '#B4471F' },
  info: { bg: '#DDEEFF', fg: '#1D5FB8' },
  leave: { bg: '#EDE7FF', fg: '#5B3FD6' },
  rose: { bg: '#FFE4EC', fg: '#8E1846' },
  neutral: { bg: '#EEF1FA', fg: '#3B3F5C' },
} as const;

export const space = { xs: 8, sm: 16, md: 24, lg: 32, xl: 40, xxl: 56, xxxl: 72 } as const;

export const fonts = {
  display: 'PlusJakartaSans_800ExtraBold', // screen titles, big numbers
  heading: 'PlusJakartaSans_700Bold', // section titles
  subheading: 'Poppins_500Medium', // labels, row titles
  body: 'Poppins_400Regular',
  strong: 'Poppins_600SemiBold', // emphasis inside body text, chips
  button: 'PlusJakartaSans_700Bold',
} as const;

export const radius = { pill: 999, card: 22, hero: 26, tile: 18, input: 16, icon: 12 } as const;

export const shadow = {
  card: { shadowColor: '#06064A', shadowOpacity: 0.1, shadowRadius: 16, shadowOffset: { width: 0, height: 12 }, elevation: 6 },
} as const;
