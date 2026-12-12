import type { SlideVisualStyle, VisualStyleId } from '../types';

export interface VisualStyleDefinition {
  id: VisualStyleId;
  label: string;
  description: string;
  /** 'draw': a marker reveals each block; 'motion': blocks fade/slide in (flat designs). */
  animation: 'draw' | 'motion';
}

export const VISUAL_STYLES: VisualStyleDefinition[] = [
  {
    id: 'pizarra',
    label: 'Pizarra blanca',
    description: 'Marcadores de colores, recuadros, flechas y escritura a mano sobre pizarra.',
    animation: 'draw',
  },
  {
    id: 'cuaderno',
    label: 'Cuaderno sketchnote',
    description: 'Papel crema, tinta fina, resaltador pastel y doodles.',
    animation: 'draw',
  },
  {
    id: 'infografia',
    label: 'Infografía corporativa',
    description: 'Diseño plano, tarjetas con tonos suaves, iconos y banda de dato clave.',
    animation: 'motion',
  },
  {
    id: 'tablero',
    label: 'Plan de acción (tablero)',
    description: 'Portapapeles con filas numeradas, iconos planos y resultado destacado.',
    animation: 'motion',
  },
];

export const SLIDE_VISUAL_STYLES: Array<{ id: SlideVisualStyle; label: string }> = [
  { id: 'editorial', label: 'Editorial (actual)' },
  ...VISUAL_STYLES.map((s) => ({ id: s.id as SlideVisualStyle, label: s.label })),
];

export const visualStyleDef = (id: VisualStyleId | undefined): VisualStyleDefinition =>
  VISUAL_STYLES.find((s) => s.id === id) ?? VISUAL_STYLES[0];
