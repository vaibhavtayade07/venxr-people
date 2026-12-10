// Venxr theme tokens (PRD §13). Use these everywhere; no hard-coded colours or spacing.
export const colors = {
  navy: '#050545', // primary text, primary buttons, top bars, icons
  bg: '#F8F9FD', // app background (Arctic White)
  sky: '#83C2F8', // accents, text on dark backgrounds — never on white
  graphite: '#1A1A1A', // body text
  lavender: '#DFE6FF', // cards, chips
  periwinkle: '#B7D2FF', // selected states
  emerald: '#04CA95', // approved, checked-in, success
  coral: '#FF7D85', // rejected, errors, late
  amber: '#FEC530', // pending, warnings
  lilac: '#B8A9FE', // badges and recognition
  white: '#FFFFFF',
} as const;

export const space = { xs: 8, sm: 16, md: 24, lg: 32, xl: 40, xxl: 56, xxxl: 72 } as const;

export const fonts = {
  heading: 'PlusJakartaSans_700Bold',
  subheading: 'PlusJakartaSans_500Medium',
  body: 'Poppins_400Regular',
  button: 'Poppins_700Bold',
} as const;

export const radius = { pill: 999, card: 16 } as const;
