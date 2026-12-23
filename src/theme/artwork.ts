// Illustration colours are separate from interactive surfaces and text.
export const WELCOME_SCENE = {
  titanium: {
    panel:'#FAF7FF', stage:'#EAE1F6', gradient:['#FBF9FF','#E1D4F1'], halo:'#D7CAE8',
    accent:'#225939', fill:'#E0F3E4', shopping:'#E4ECE2', cue:'#EFE9F8',
  },
  nebula: {
    panel:'#30293D', stage:'#282136', gradient:['#352D46','#221B30'], halo:'#4D405E',
    accent:'#A4E4B5', fill:'#263F30', shopping:'#222E28', cue:'#332A43',
  },
} as const;

export const INTRO = {
  space: '#050509',
  glow: '#0B0A11',
  flare: '#EBDFFF',
  wordmark: '#FAF5FF',
  arrow: '#9677BF',
  scrim: '#12102080',
  selected: '#DBC6FF',
  ink: '#332344',
  star: '#C4BED3',
  shadow: '#24142C',
  handle: '#D8CEE4',
  toast: '#241C36',
  chip: '#211C2A',
} as const;
export const HEADER_ART = {
  lightBeam: ['#00F2FF', '#22D3EE', '#60A5FA', '#00F2FF'],
  darkBeam: ['#A855F7', '#7C3AED', '#22D3EE', '#A855F7'],
  light: ['#FDFDFD', '#E8E8E8', '#D1D1D1'],
  dark: ['#0D111F', '#020408'],
  highlight: ['rgba(45,58,104,0.55)', 'rgba(13,17,31,0.0)'],
  darkText: '#F8FAFC',
  lightText: '#1A1A1B',
  glow: 'rgba(168,85,247,0.55)',
  clear: 'rgba(0,0,0,0.0)',
  base: '#FFFFFF',
  edge: 'rgba(176,181,187,0.85)',
} as const;
