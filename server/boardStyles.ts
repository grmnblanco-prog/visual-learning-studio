// Per-style prompts for the composed slides ("láminas") animated by the whiteboard video engine.

export type BoardStyle = 'pizarra' | 'cuaderno' | 'infografia' | 'tablero';

export interface BoardSpec {
  style: BoardStyle;
  portrait: boolean;
}

export function parseBoardStyle(raw: unknown): BoardStyle {
  return raw === 'cuaderno' || raw === 'infografia' || raw === 'tablero' ? raw : 'pizarra';
}

const ASPECT_NOTE = {
  landscape: 'Wide 16:9 landscape composition.',
  portrait:
    'Tall 9:16 vertical composition for mobile Shorts/Reels: stack title and blocks from top to bottom in a single column, extra-large text readable on a phone, keep the bottom 15% free of important content.',
};

const IMAGE_PROMPTS: Record<BoardStyle, (aspect: string) => string> = {
  pizarra: (aspect) =>
    `A complete ${aspect} educational whiteboard explainer slide, photographed straight-on, filling the whole frame: clean white dry-erase board background, everything hand-drawn with chisel-tip markers. Large hand-lettered title at the top in navy ink (#1E3A5F) with a colored marker underline. Content organized in 2 to 4 rounded hand-drawn boxes, each outlined in a different marker color (blue #2563EB, teal #0D9488, purple #9333EA, orange #EA580C, green #16A34A) with a light tint fill, a short bold heading and 2-3 very short bullet points. Simple friendly doodle icons inside the boxes (people, robots, globes, gears, rockets, charts, targets, scales, stars). Curved sketchy arrows connecting the ideas in reading order. Key numbers and percentages written big and circled or highlighted in orange. Small decorative doodles (stars, sparkles, checkmarks). Generous margins, uncluttered, very legible handwriting, every word spelled exactly as given, no extra text, no photorealism, no people photos, no dark background, no border or frame around the board.`,
  cuaderno: (aspect) =>
    `A complete ${aspect} educational sketchnote page drawn with fine black ink pens on warm cream notebook paper (#FBF6EA), flat scan filling the whole frame. Big hand-lettered title at the top with a soft yellow highlighter stroke behind it. Content in 2 to 4 rounded hand-drawn boxes, each with a small pastel highlighter pill label as header (lavender, peach, mint, sky blue, butter yellow) and 2-3 short bullet points with tiny checkmarks or dots. Cute minimal doodle icons (people, lightbulbs, gears, targets, charts, books, clocks), thin sketchy arrows linking ideas in reading order, key numbers highlighted in pastel. Optional conclusion strip at the bottom with a highlighted label. Neat, legible handwriting, every word spelled exactly as given, no extra text, no photorealism, no dark background, no notebook spiral or page edges.`,
  infografia: (aspect) =>
    `A complete ${aspect} clean modern corporate infographic slide in flat vector style filling the whole frame. Very light blue-grey gradient background with a faint world map pattern. Small rounded category pill at the top, a large bold dark navy (#0F2A4A) sans-serif title and a grey subtitle line. 2 to 4 rounded cards with soft pastel fills (light blue, light orange, light green, lavender) and thin matching borders, each with a simple flat icon inside a soft circle, a bold heading and one or two short lines. A dark navy rounded banner near the bottom with a white icon and the key data point in bold white text, the main number highlighted in light blue. Tiny source footnote. Crisp, professional, high legibility, generous spacing, every word spelled exactly as given, no extra text, no hand-drawn look, no photos, no 3D.`,
  tablero: (aspect) =>
    `A complete ${aspect} flat vector illustration of an action-plan clipboard filling the frame: a light cream clipboard with a metal clip at the top, on a soft light grey-blue background with subtle decorative lines and dots. Inside the clipboard: a bold dark navy title, then 3 to 4 white rounded rows, each with a colored numbered circle (blue, orange, green, purple), a bold heading, one short data line and a small flat icon on the right. At the bottom a pale yellow rounded result box with a trophy or target icon and a short highlighted conclusion. Clean, friendly, professional, legible sans-serif text, every word spelled exactly as given, no extra text, no photos, no 3D.`,
};

export function boardImagePrompt(spec: BoardSpec, content: string): string {
  const aspect = spec.portrait ? '9:16 vertical' : '16:9';
  return `${IMAGE_PROMPTS[spec.style](aspect)} ${ASPECT_NOTE[spec.portrait ? 'portrait' : 'landscape']}\n\n${content}`;
}

export function referenceImageNote(style: BoardStyle): string {
  const what =
    style === 'pizarra'
      ? 'marker stroke weight, hand-lettering, color palette, box and arrow style, icon style, white board background'
      : style === 'cuaderno'
        ? 'ink line weight, handwriting, pastel highlighter colors, box and label style, doodle icons, paper tone'
        : 'color palette, card shapes, icon style, typography weight, background treatment';
  return `The attached image is a STYLE REFERENCE ONLY. Match its visual language (${what}) but do NOT copy its text, layout or content.`;
}

const SVG_AESTHETIC: Record<BoardStyle, string> = {
  pizarra: `- Fondo blanco puro (#FFFFFF).
- Trazos de rotulador azul marino (#1E3A5F), verde (#15803D), naranja (#EA580C) y resaltador amarillo (#FEF08A).
- Título grande arriba con subrayado de color, 2 a 4 recuadros de colores distintos (azul, verde azulado, morado, naranja) con encabezado y viñetas cortas, flechas curvas que conectan las ideas, un icono simple por recuadro y las cifras clave destacadas en grande.
- Usa font-family="Patrick Hand, Comic Sans MS, cursive" en todos los textos.`,
  cuaderno: `- Fondo de papel crema (#FBF6EA).
- Trazo fino de tinta negra (#1F2937), resaltador pastel (amarillo #FDE68A, lavanda #DDD6FE, melocotón #FED7AA, menta #BBF7D0) detrás del título y de las etiquetas de cada recuadro.
- Recuadros redondeados con etiqueta tipo píldora pastel como encabezado, viñetas con checks, doodles sencillos y flechas finas.
- Usa font-family="Patrick Hand, Comic Sans MS, cursive" en todos los textos.`,
  infografia: `- Fondo con degradado muy claro gris azulado (#F8FAFC a #E8EEF6).
- Título en azul marino (#0F2A4A) en negrita sans-serif, subtítulo gris, píldora de categoría arriba.
- 2 a 4 tarjetas redondeadas con relleno pastel (azul #E0EDFF, naranja #FFEBD9, verde #DFF5E6) y borde fino del mismo tono, icono plano dentro de un círculo suave, encabezado en negrita y una línea corta.
- Banda inferior azul marino redondeada con el dato clave en blanco y la cifra en azul claro (#93C5FD).
- Usa font-family="DM Sans, Segoe UI, Arial, sans-serif".`,
  tablero: `- Fondo gris azulado suave (#EEF2F7) con líneas y puntos decorativos sutiles.
- Portapapeles crema (#FFF8EC) con pinza metálica gris arriba; título en azul marino en negrita.
- 3 o 4 filas blancas redondeadas, cada una con círculo numerado de color (azul #2563EB, naranja #EA580C, verde #16A34A, morado #9333EA), encabezado en negrita, una línea de dato y un icono plano a la derecha.
- Caja de resultado amarilla pálida (#FEF3C7) abajo con icono de trofeo.
- Usa font-family="DM Sans, Segoe UI, Arial, sans-serif".`,
};

export function boardSvgSpec(spec: BoardSpec): { width: number; height: number; contents: (scene: string) => string; aesthetic: string } {
  const [width, height] = spec.portrait ? [720, 1280] : [1280, 720];
  return {
    width,
    height,
    contents: (scene) =>
      `Diseña una lámina didáctica completa (${spec.portrait ? '9:16 vertical, bloques apilados de arriba a abajo' : '16:9'}) que contenga exactamente esta escena:\n"${scene}"`,
    aesthetic: `${SVG_AESTHETIC[spec.style]}
- Tamaño mínimo de texto ${spec.portrait ? 30 : 22}px y 40px de margen en todos los bordes; ningún texto cortado.`,
  };
}
