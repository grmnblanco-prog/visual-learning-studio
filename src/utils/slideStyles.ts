import type { CSSProperties } from 'react';
import type { SlideVisualStyle } from '../types';

export interface SlideColors {
  bg: string;
  surface: string;
  text: string;
  muted: string;
  accent: string;
  accentText: string;
}

export interface SlideStyleTheme {
  colors: SlideColors;
  /** Extra styles for the slide root (background texture, font family). */
  root: CSSProperties;
  /** Heading font class; empty when the font comes from `root`. */
  headingClass: string | null;
  title: CSSProperties;
  /** Hides the editorial radial accents / top bar. */
  decorations: boolean;
  card: (base: CSSProperties, index?: number) => CSSProperties;
  badge: (index: number) => CSSProperties;
  /** Small header pill (sketchnote/infographic look) for card headings. */
  pill: (index: number) => CSSProperties | null;
}

const HAND = '"Patrick Hand", "Caveat", "Comic Sans MS", cursive';
const MARKERS = ['#2563EB', '#0D9488', '#9333EA', '#EA580C', '#16A34A'];
const MARKER_TINTS = ['#DBEAFE', '#CCFBF1', '#F3E8FF', '#FFEDD5', '#DCFCE7'];
const PASTELS = ['#FDE68A', '#DDD6FE', '#FED7AA', '#BBF7D0', '#BAE6FD'];
const CARD_TINTS = ['#E0EDFF', '#FFEBD9', '#DFF5E6', '#EEE5FF'];
const CARD_BORDERS = ['#93B8F5', '#F5B98A', '#8FD3A6', '#C4B1F5'];
const ROW_BADGES = ['#2563EB', '#EA580C', '#16A34A', '#9333EA'];

const at = <T,>(list: T[], i: number) => list[((i % list.length) + list.length) % list.length];

export function getSlideStyleTheme(style: SlideVisualStyle | undefined, base: SlideColors): SlideStyleTheme {
  switch (style) {
    case 'pizarra':
      return {
        colors: { bg: '#FFFFFF', surface: '#FFFFFF', text: '#1E3A5F', muted: '#334E68', accent: '#EA580C', accentText: '#FFFFFF' },
        root: {
          fontFamily: HAND,
          backgroundImage: 'radial-gradient(ellipse at 45% 40%, #FFFFFF 55%, #EEF2F7 100%)',
          boxShadow: 'inset 0 0 0 6px #CBD5E1',
        },
        headingClass: '',
        title: {
          textDecorationLine: 'underline',
          textDecorationColor: '#EA580C',
          textDecorationThickness: '0.12em',
          textUnderlineOffset: '0.18em',
        },
        decorations: false,
        card: (_b, i = 0) => ({
          backgroundColor: `${at(MARKER_TINTS, i)}99`,
          border: `2.5px solid ${at(MARKERS, i)}`,
          borderRadius: '14px 18px 12px 16px',
        }),
        badge: (i) => ({ backgroundColor: at(MARKERS, i), color: '#FFFFFF' }),
        pill: () => null,
      };
    case 'cuaderno':
      return {
        colors: { bg: '#FBF6EA', surface: '#FFFDF7', text: '#1F2937', muted: '#4B5563', accent: '#7C3AED', accentText: '#FFFFFF' },
        root: {
          fontFamily: HAND,
          backgroundImage: 'repeating-linear-gradient(to bottom, transparent 0 27px, rgba(148,163,184,0.18) 27px 28px)',
        },
        headingClass: '',
        title: {
          backgroundImage: 'linear-gradient(transparent 52%, #FDE68A 52%, #FDE68A 92%, transparent 92%)',
          padding: '0 0.15em',
          boxDecorationBreak: 'clone',
          WebkitBoxDecorationBreak: 'clone',
        },
        decorations: false,
        card: () => ({ backgroundColor: '#FFFDF7', border: '1.5px solid #1F2937', borderRadius: 16 }),
        badge: (i) => ({ backgroundColor: at(PASTELS, i), color: '#1F2937', border: '1.2px solid #1F2937' }),
        pill: (i) => ({ backgroundColor: at(PASTELS, i), color: '#1F2937', borderRadius: 999, padding: '0 0.55em' }),
      };
    case 'infografia':
      return {
        colors: { bg: '#F8FAFC', surface: '#EAF2FF', text: '#0F2A4A', muted: '#475569', accent: '#1D4ED8', accentText: '#FFFFFF' },
        root: {
          backgroundImage:
            'radial-gradient(rgba(15,42,74,0.07) 1px, transparent 1.2px), linear-gradient(135deg, #F8FAFC 0%, #E8EEF6 100%)',
          backgroundSize: '14px 14px, 100% 100%',
        },
        headingClass: 'font-display',
        title: { color: '#0F2A4A' },
        decorations: false,
        card: (_b, i = 0) => ({
          backgroundColor: at(CARD_TINTS, i),
          border: `1px solid ${at(CARD_BORDERS, i)}`,
          borderRadius: 14,
        }),
        badge: (i) => ({ backgroundColor: '#FFFFFF', color: at(ROW_BADGES, i), boxShadow: `0 0 0 2px ${at(CARD_BORDERS, i)}` }),
        pill: () => ({ backgroundColor: '#0F2A4A', color: '#FFFFFF', borderRadius: 999, padding: '0 0.6em' }),
      };
    case 'tablero':
      return {
        colors: { bg: '#EEF2F7', surface: '#FFFFFF', text: '#0F2A4A', muted: '#475569', accent: '#2563EB', accentText: '#FFFFFF' },
        root: {
          backgroundImage:
            'linear-gradient(#FFF8EC, #FFF8EC), linear-gradient(135deg, #F1F5F9 0%, #E2E8F0 100%)',
          backgroundSize: 'calc(100% - 28px) calc(100% - 34px), 100% 100%',
          backgroundPosition: '14px 26px, 0 0',
          backgroundRepeat: 'no-repeat',
        },
        headingClass: 'font-display',
        title: { color: '#0F2A4A' },
        decorations: false,
        card: () => ({
          backgroundColor: '#FFFFFF',
          border: '1px solid #E2E8F0',
          borderRadius: 12,
          boxShadow: '0 1px 3px rgba(15,23,42,0.08)',
        }),
        badge: (i) => ({ backgroundColor: at(ROW_BADGES, i), color: '#FFFFFF', borderRadius: 999 }),
        pill: () => null,
      };
    default:
      return {
        colors: base,
        root: {},
        headingClass: null,
        title: {},
        decorations: true,
        card: (b) => b,
        badge: () => ({ backgroundColor: base.accent, color: base.accentText }),
        pill: () => null,
      };
  }
}
