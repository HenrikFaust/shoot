/** Hand-drawn cartoon icons for the mode tiles (thick outlines, flat colours). */
const O = 'stroke="#18203a" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"';

const ART: Record<string, string> = {
  tdm: `<g ${O}><path d="M30 92 L82 30 L92 40 L40 102 Z" fill="#e6ecf5"/><path d="M90 92 L38 30 L28 40 L80 102 Z" fill="#e6ecf5"/><rect x="22" y="86" width="26" height="12" rx="3" fill="#ffd23f" transform="rotate(-50 35 92)"/><rect x="72" y="86" width="26" height="12" rx="3" fill="#ffd23f" transform="rotate(50 85 92)"/></g>`,
  flag: `<g ${O}><rect x="34" y="18" width="8" height="90" rx="3" fill="#ffffff"/><path d="M42 22 C60 14 72 34 94 24 L94 64 C72 74 60 54 42 62 Z" fill="#ef4444"/><circle cx="38" cy="16" r="7" fill="#ffd23f"/></g>`,
  zone: `<g ${O}><circle cx="60" cy="62" r="42" fill="#ffffff"/><circle cx="60" cy="62" r="28" fill="#3fcf6e"/><circle cx="60" cy="62" r="12" fill="#ffffff"/></g>`,
  ladder: `<g ${O}><rect x="30" y="18" width="10" height="90" rx="3" fill="#c98a4b"/><rect x="80" y="18" width="10" height="90" rx="3" fill="#c98a4b"/><rect x="36" y="32" width="48" height="8" fill="#e8b56f"/><rect x="36" y="56" width="48" height="8" fill="#e8b56f"/><rect x="36" y="80" width="48" height="8" fill="#e8b56f"/><path d="M62 4 L76 22 L48 22 Z" fill="#ffd23f"/></g>`,
  last: `<g ${O}><path d="M22 44 L60 26 L98 44 L60 62 Z" fill="#ffb366"/><path d="M22 44 L60 62 L60 104 L22 86 Z" fill="#ff8a1f"/><path d="M98 44 L60 62 L60 104 L98 86 Z" fill="#c25d00"/><path d="M60 62 L52 78 L64 86 L58 104" fill="none"/></g>`,
  yard: `<g ${O}><rect x="14" y="58" width="58" height="34" rx="3" fill="#ff7a2f"/><rect x="48" y="26" width="58" height="34" rx="3" fill="#2f7fe0"/><path d="M26 64 V86 M38 64 V86 M50 64 V86 M60 64 V86 M60 32 V54 M72 32 V54 M84 32 V54 M96 32 V54" fill="none" stroke-width="4"/></g>`,
  sabotage: `<g ${O}><circle cx="56" cy="70" r="34" fill="#4a505e"/><rect x="62" y="28" width="20" height="14" rx="3" fill="#8d96a8" transform="rotate(35 72 35)"/><path d="M82 26 Q92 12 102 18" fill="none"/><circle cx="46" cy="60" r="8" fill="#8d96a8" stroke-width="0"/></g>`,
  gold: `<g ${O}><path d="M20 84 L32 60 L88 60 L100 84 Z" fill="#ffd23f"/><path d="M36 58 L46 36 L74 36 L84 58 Z" fill="#ffe680"/></g>`,
  lava: `<g ${O}><path d="M14 100 L46 34 L74 34 L106 100 Z" fill="#8b5a2b"/><path d="M46 34 Q60 46 74 34 L68 52 Q60 60 52 52 Z" fill="#ff5a1f"/><path d="M52 30 Q48 16 56 8" fill="none"/><path d="M68 30 Q74 18 70 10" fill="none"/></g>`,
};

export const MODE_COLORS: Record<string, string> = {
  tdm: '#2f6fe4', flag: '#e03b3b', zone: '#1fa060', ladder: '#8e5cff',
  last: '#ff7a2f', yard: '#0f8fb0', sabotage: '#4a505e', gold: '#c99a00', lava: '#a8401a',
};

export function modeArt(id: string, size = 120): string {
  return `<svg viewBox="0 0 120 120" width="${size}" height="${size}" aria-hidden="true">${ART[id] ?? ART.tdm}</svg>`;
}
