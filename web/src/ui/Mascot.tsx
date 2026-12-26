// Dhartu the tractor, drawn by hand as SVG so it needs no image files.
import { tr } from '@/lib/tr'
export function Mascot({ size = 96, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 120 112" width={size} height={(size * 112) / 120} className={className} role="img" aria-label={tr('Dhartu, the Dharti tractor')}>
      <ellipse cx="60" cy="106" rx="46" ry="5" fill="#000" opacity=".18" />
      <circle className="puff" cx="85" cy="14" r="5" fill="#dfe8dc" />
      <rect x="82" y="18" width="6" height="26" rx="3" fill="#2c3a31" />
      <g>
        <rect x="2" y="52" width="26" height="54" rx="11" fill="#26312a" />
        <rect x="92" y="52" width="26" height="54" rx="11" fill="#26312a" />
        {[58, 70, 82, 94].map((y) => <g key={y} fill="#3f4f45"><rect x="2" y={y} width="12" height="5" rx="2" /><rect x="106" y={y} width="12" height="5" rx="2" /></g>)}
        <rect x="8" y="66" width="14" height="26" rx="6" fill="#e0a100" /><rect x="98" y="66" width="14" height="26" rx="6" fill="#e0a100" />
      </g>
      <path d="M36 40c0-13 9-22 24-22s24 9 24 22z" fill="#d9ecdf" opacity=".55" />
      <path d="M33 21h54a4 4 0 0 1 4 4v3H29v-3a4 4 0 0 1 4-4z" fill="#e0a100" />
      <rect x="34" y="27" width="4" height="18" fill="#b98300" /><rect x="82" y="27" width="4" height="18" fill="#b98300" />
      <path d="M26 54c0-9 7-15 16-15h36c9 0 16 6 16 15v34c0 7-5 12-12 12H38c-7 0-12-5-12-12z" fill="#3f9a5f" />
      <path d="M26 54c0-9 7-15 16-15h36c9 0 16 6 16 15v5H26z" fill="#5bb67a" />
      <g>
        <circle cx="44" cy="63" r="11" fill="#fff" /><circle cx="76" cy="63" r="11" fill="#fff" />
        <g className="eye"><circle cx="46" cy="64" r="5.5" fill="#1b241e" /><circle cx="74" cy="64" r="5.5" fill="#1b241e" /><circle cx="48" cy="62" r="1.8" fill="#fff" /><circle cx="76" cy="62" r="1.8" fill="#fff" /></g>
      </g>
      <path d="M46 80q14 12 28 0" fill="none" stroke="#14351f" strokeWidth="4" strokeLinecap="round" />
      <circle cx="34" cy="78" r="4" fill="#ffc7a8" opacity=".7" /><circle cx="86" cy="78" r="4" fill="#ffc7a8" opacity=".7" />
      <rect x="40" y="93" width="40" height="6" rx="3" fill="#e0a100" />
    </svg>
  )
}

export function Logo({ light = false, small = false }: { light?: boolean; small?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span className={`grid place-items-center rounded-xl ${small ? 'size-8' : 'size-10'} ${light ? 'glass' : 'bg-brand-soft'}`}>
        <svg viewBox="0 0 32 32" className={small ? 'size-5' : 'size-6'} aria-hidden="true">
          <path d="M3 24c5-3 21-3 26 0v5H3z" fill="#e0a100" />
          <path d="M16 25V13" stroke={light ? '#fff' : 'var(--brand)'} strokeWidth="2.6" strokeLinecap="round" />
          <path d="M16 15C16 8 10 5 4 6c0 7 5 10 12 9zM16 12c0-6 5-9 12-9 0 7-5 11-12 9z" fill={light ? '#bfe3c8' : 'var(--brand)'} />
        </svg>
      </span>
      <span className={`font-head font-bold leading-none ${small ? 'text-lg' : 'text-xl'}`}>Dharti OS</span>
    </span>
  )
}
