import { SketchnoteBlock } from '../../types';

interface DoodleProps {
  icon: SketchnoteBlock['icon'] | 'glow-bulb';
  inkColor: string;
  accentColor: string;
  x?: number;
  y?: number;
  scale?: number;
}

export function SketchnoteDoodle({
  icon,
  inkColor,
  accentColor,
  x = 0,
  y = 0,
  scale = 1,
}: DoodleProps) {
  return (
    <g transform={`translate(${x}, ${y}) scale(${scale})`}>
      {icon === 'layers' && (
        <g stroke={inkColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M8 58 L64 58" />
          <rect x="14" y="42" width="10" height="16" rx="1.5" fill={accentColor} fillOpacity="0.35" />
          <rect x="28" y="34" width="10" height="24" rx="1.5" fill={accentColor} fillOpacity="0.5" />
          <rect x="42" y="25" width="10" height="33" rx="1.5" fill={accentColor} fillOpacity="0.65" />
          <path d="M12 36 Q32 24 54 12" strokeWidth="2.2" />
          <path d="M47 12 L55 11 L53 19" strokeWidth="2.2" />
        </g>
      )}

      {icon === 'target' && (
        <g stroke={inkColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <ellipse cx="36" cy="58" rx="22" ry="4.5" fill={accentColor} fillOpacity="0.28" />
          <path d="M24 56 L32 16 Q36 14 40 16 L48 56 Z" fill="#FDE68A" fillOpacity="0.7" />
          <path d="M28 38 L44 38" stroke="#EA580C" strokeWidth="4.2" />
          <path d="M26 48 L46 48" stroke="#EA580C" strokeWidth="4.2" />
          <path d="M22 57 L50 57" strokeWidth="2.2" />
        </g>
      )}

      {icon === 'zap' && (
        <g stroke={inkColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M24 8 L22 15 M36 6 L36 14 M48 8 L50 15" strokeWidth="1.9" />
          <circle cx="36" cy="30" r="7" fill={accentColor} fillOpacity="0.32" />
          <circle cx="21" cy="34" r="5.5" fill={accentColor} fillOpacity="0.24" />
          <circle cx="51" cy="34" r="5.5" fill={accentColor} fillOpacity="0.24" />
          <path d="M24 58 C24 46, 48 46, 48 58 Z" fill={accentColor} fillOpacity="0.45" />
          <path d="M12 58 C12 49, 24 49, 25 58" fill={accentColor} fillOpacity="0.25" />
          <path d="M47 58 C48 49, 60 49, 60 58" fill={accentColor} fillOpacity="0.25" />
        </g>
      )}

      {icon === 'compass' && (
        <g stroke={inkColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="36" cy="36" r="22" fill={accentColor} fillOpacity="0.14" />
          <circle cx="36" cy="36" r="16" strokeDasharray="3 3" strokeOpacity="0.5" />
          <polygon points="36,19 42,36 36,34 30,36" fill={accentColor} fillOpacity="0.75" />
          <polygon points="36,53 42,36 36,38 30,36" fill="#FFFFFF" fillOpacity="0.85" />
          <circle cx="36" cy="36" r="2.5" fill={inkColor} />
        </g>
      )}

      {icon === 'git-branch' && (
        <g stroke={inkColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <circle cx="18" cy="20" r="6" fill={accentColor} fillOpacity="0.4" />
          <circle cx="18" cy="52" r="6" fill={accentColor} fillOpacity="0.25" />
          <circle cx="52" cy="28" r="7" fill={accentColor} fillOpacity="0.55" />
          <path d="M18 26 L18 46" />
          <path d="M24 20 C36 20, 36 28, 45 28" />
          <path d="M24 52 C38 52, 42 40, 48 34" />
        </g>
      )}

      {icon === 'check' && (
        <g stroke={inkColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M16 14 L56 14 L52 44 L14 44 Z" fill={accentColor} fillOpacity="0.2" />
          <path d="M12 48 L54 48 L59 58 L7 58 Z" fill={accentColor} fillOpacity="0.35" />
          <path d="M26 27 L33 34 L46 21" stroke={accentColor} strokeWidth="3" />
          <path d="M58 10 L62 6 M63 16 L68 15 M60 22 L65 24" strokeWidth="1.6" />
        </g>
      )}

      {icon === 'book' && (
        <g stroke={inkColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M10 18 C20 14, 30 16, 36 22 L36 54 C30 48, 20 46, 10 50 Z" fill={accentColor} fillOpacity="0.22" />
          <path d="M62 18 C52 14, 42 16, 36 22 L36 54 C42 48, 52 46, 62 50 Z" fill="#FFFFFF" fillOpacity="0.7" />
          <path d="M16 27 L29 27 M16 35 L29 35 M43 27 L56 27 M43 35 L56 35" strokeOpacity="0.7" />
        </g>
      )}

      {(icon === 'lightbulb' || icon === 'glow-bulb') && (
        <g stroke={inkColor} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none">
          <path d="M36 4 L36 11 M16 12 L21 17 M56 12 L51 17 M8 31 L15 31 M57 31 L64 31" strokeWidth="2.2" />
          <path
            d="M25 41 C18 35, 19 20, 36 18 C53 20, 54 35, 47 41 C44 44, 43 47, 43 50 L29 50 C29 47, 28 44, 25 41 Z"
            fill="#FDE047"
            fillOpacity="0.82"
          />
          <path d="M32 39 C30 33, 33 29, 36 33 C39 29, 42 33, 40 39" strokeWidth="1.7" />
          <rect x="29" y="51" width="14" height="4.5" rx="1.5" fill="#CBD5E1" />
          <rect x="31" y="56.5" width="10" height="4" rx="1.5" fill="#94A3B8" />
        </g>
      )}
    </g>
  );
}
