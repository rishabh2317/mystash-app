import type { ThemeModeName } from './tokens';

// Paired inks and surfaces stay together when switching theme. Floating surfaces
// must be opaque even over a bright photo or an immersive player.
export const CHROME = {
  titanium: {
    toast: '#FFFFFF', activeTab: '#EEE8F7', count: '#EEE5F5', publicBadge: '#EDF7F1',
    dangerTint: 'rgba(185,28,28,0.14)',
    notice: {surface:'#FFF9F4', edge:'#E5CCB9', badge:'#F8EBDD'},
    verification: {
      VERIFIED: ['#DCFCE7', '#166534'], UNVERIFIED: ['#FEF3C7', '#92400E'],
      RESOLVING: ['#E0F2FE', '#0369A1'], UNRESOLVED: ['#E2E8F0', '#334155'],
    },
  },
  nebula: {
    toast: '#1F1F1F', activeTab: '#332A41', count: '#382A43', publicBadge: '#202E28',
    dangerTint: 'rgba(252,165,165,0.2)',
    notice: {surface:'#29221F', edge:'#665043', badge:'#3D3029'},
    verification: {
      VERIFIED: ['#14532D', '#BBF7D0'], UNVERIFIED: ['#78350F', '#FDE68A'],
      RESOLVING: ['#0C4A6E', '#7DD3FC'], UNRESOLVED: ['#334155', '#E2E8F0'],
    },
  },
} as const satisfies Record<ThemeModeName, object>;

// Media is always displayed on a dark stage, regardless of the app canvas.
export const MEDIA = {
  reel: ['#05070A', '#0A0E14', '#05070A'],
  thumbnail: '#111111', badge: 'rgba(0,0,0,0.55)', badgeInk: '#F8FAFC',
  recovery: 'rgba(0,0,0,0.65)', attribution: 'rgba(0,0,0,0.75)',
  actionScrim: 'rgba(28,19,42,0.58)',
} as const;

export const BRAND_ART = {
  instagram: ['#FFDC80', '#F56040', '#E1306C', '#C13584', '#5851DB'],
  orb: ['#251A4000', '#251A40', '#171E3F', '#171E3F00'], orbShadow: '#140D28',
  logoPaper: '#FFFFFF',
  monograms: [
    ['#E4DDF8', '#503780'], ['#D4EDE8', '#185A51'], ['#FFE6CD', '#7B441D'],
    ['#DCEAFF', '#305589'], ['#FADFE5', '#79364C'],
  ],
} as const;
