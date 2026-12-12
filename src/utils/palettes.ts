import { CarouselPalette } from '../types';

export const CAROUSEL_PALETTES: CarouselPalette[] = [
  {
    id: 'cobalto-editorial',
    name: 'Cobalto Editorial',
    bg: '#F8FAFC',
    surface: '#FFFFFF',
    text: '#0F172A',
    muted: '#475569',
    accent: '#2563EB',
    accentText: '#FFFFFF',
  },
  {
    id: 'pizarra-nocturna',
    name: 'Pizarra Nocturna',
    bg: '#0F172A',
    surface: '#1E293B',
    text: '#F8FAFC',
    muted: '#94A3B8',
    accent: '#38BDF8',
    accentText: '#0F172A',
  },
  {
    id: 'papel-tinta',
    name: 'Papel y Tinta',
    bg: '#F5F4F0',
    surface: '#FFFFFF',
    text: '#1C1917',
    muted: '#57534E',
    accent: '#0F766E',
    accentText: '#FFFFFF',
  },
  {
    id: 'grafito-ambar',
    name: 'Grafito y Ámbar',
    bg: '#18181B',
    surface: '#27272A',
    text: '#FAFAFA',
    muted: '#A1A1AA',
    accent: '#F59E0B',
    accentText: '#18181B',
  },
  {
    id: 'botanica-serena',
    name: 'Botánica Serena',
    bg: '#F2F7F4',
    surface: '#FFFFFF',
    text: '#143326',
    muted: '#4B6358',
    accent: '#059669',
    accentText: '#FFFFFF',
  },
];

export const WHITEBOARD_COLORS = {
  paper: '#FFFFFF',
  ink: '#1E3A5F',
  inkStrong: '#0F2942',
  muted: '#486581',
  green: '#15803D',
  greenTint: '#DCFCE7',
  orange: '#EA580C',
  orangeTint: '#FFEDD5',
  yellow: '#CA8A04',
  yellowHighlight: '#FEF08A',
  yellowStrong: '#FDE047',
  blueTint: '#DBEAFE',
} as const;

export const SKETCH_PALETTES: Array<{
  id: string;
  name: string;
  paper: string;
  ink: string;
  muted: string;
  accents: string[];
}> = [
  {
    id: 'whiteboard-clasico',
    name: 'Whiteboard Learning (Pizarra blanca)',
    paper: '#FFFFFF',
    ink: '#1E3A5F',
    muted: '#486581',
    accents: ['#1E3A5F', '#15803D', '#EA580C', '#CA8A04'],
  },
  {
    id: 'whiteboard-consultoria',
    name: 'Whiteboard Consultor (Énfasis verde/naranja)',
    paper: '#FFFFFF',
    ink: '#1D3557',
    muted: '#475569',
    accents: ['#15803D', '#1E3A5F', '#EA580C', '#B45309'],
  },
  {
    id: 'cuaderno-tinta',
    name: 'Papel Tinta Suave',
    paper: '#FFFFFF',
    ink: '#1E3A5F',
    muted: '#486581',
    accents: ['#1E3A5F', '#15803D', '#EA580C', '#CA8A04'],
  },
  {
    id: 'estudio-tecnico',
    name: 'Whiteboard Técnico',
    paper: '#FFFFFF',
    ink: '#0F2942',
    muted: '#475569',
    accents: ['#1E3A5F', '#15803D', '#EA580C', '#CA8A04'],
  },
  {
    id: 'pizarra-estudio',
    name: 'Pizarra Nocturna',
    paper: '#0F172A',
    ink: '#F8FAFC',
    muted: '#94A3B8',
    accents: ['#60A5FA', '#4ADE80', '#FB923C', '#FACC15'],
  },
];

