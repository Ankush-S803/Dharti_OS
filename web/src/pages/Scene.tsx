// The picture on the home and sign-in pages: a tractor sows one row and the seeds come up behind it.
import { motion } from 'motion/react'
import { cn } from '@/ui/kit'

const SPROUTS = [...Array(17)].map((_, i) => 40 + i * 62)

export function Scene({ className = 'h-[max(420px,29.17vw)]', align = 'xMidYMax' }: { className?: string; align?: 'xMidYMax' | 'xMaxYMax' }) {
  return (
    <svg viewBox="0 0 1440 420" preserveAspectRatio={`${align} slice`} className={cn('absolute inset-x-0 bottom-0 w-full overflow-visible', className)} aria-hidden="true">
      <defs>
        <radialGradient id="sun"><stop offset="0" stopColor="#ffd45e" /><stop offset=".35" stopColor="#e0a100" stopOpacity=".75" /><stop offset="1" stopColor="#e0a100" stopOpacity="0" /></radialGradient>
        <linearGradient id="soil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#3a3a24" /><stop offset="1" stopColor="#17201a" /></linearGradient>
      </defs>
      <circle cx="1130" cy="128" r="190" fill="url(#sun)" />
      <circle cx="1130" cy="128" r="42" fill="#ffd976" />
      <path d="M0 150Q180 96 380 134T760 122T1120 138T1440 108V220H0z" fill="#1f5a3c" />
      <path d="M0 172Q260 138 520 160T1010 154T1440 146V240H0z" fill="#17472f" />
      {[90, 128, 610, 660, 1320].map((x, i) => <g key={x} fill="#0f3825"><rect x={x - 2} y={136 + (i % 2) * 8} width="4" height="24" /><circle cx={x} cy={128 + (i % 2) * 8} r={15 - (i % 3) * 2} /></g>)}
      <rect y="176" width="1440" height="244" fill="url(#soil)" />
      {[...Array(27)].map((_, i) => { const x = 720 + (i - 13) * 34; return <path key={i} d={`M${x} 176L${720 + (i - 13) * 150} 420`} stroke={i % 2 ? '#4d4a2b' : '#0f1712'} strokeWidth={i % 2 ? 5 : 9} opacity=".5" /> })}
      <path d="M0 266H1440" stroke="#0f1712" strokeWidth="16" opacity=".55" />
      {SPROUTS.map((x, i) => (
        <motion.g key={x} style={{ transformBox: 'fill-box', originX: 0.5, originY: 1 }} initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 0.45 + i * 0.165, type: 'spring', stiffness: 260, damping: 14 }}>
          <path d={`M${x} 266v-20`} stroke="#8fd3a0" strokeWidth="3" /><path d={`M${x} 252c-2-9-10-12-17-11 1 8 8 13 17 11zM${x} 248c2-9 10-12 17-11-1 8-8 13-17 11z`} fill="#8fd3a0" />
        </motion.g>
      ))}
      <motion.g initial={{ x: -260 }} animate={{ x: 1010 }} transition={{ duration: 3.4, ease: [0.3, 0.1, 0.3, 1] }}>
        <path d="M0 226h54l10 26H-8z" fill="#e0a100" /><rect x="46" y="240" width="44" height="6" fill="#8a6400" />
        {[2, 18, 34, 50].map((x) => <path key={x} d={`M${x} 252v14`} stroke="#c9d6cc" strokeWidth="4" />)}
        <rect x="180" y="176" width="6" height="36" rx="3" fill="#26312a" /><circle className="puff" cx="183" cy="170" r="7" fill="#dfe8dc" />
        <path d="M96 172h58l8 48h-66z" fill="#cfe6d6" opacity=".45" /><path d="M88 164h74a6 6 0 0 1 6 6v4H84v-4a6 6 0 0 1 4-6z" fill="#e0a100" />
        <rect x="92" y="174" width="6" height="44" fill="#b98300" /><rect x="152" y="174" width="6" height="40" fill="#b98300" />
        <path d="M84 216h72v-6h58c10 0 16 7 16 16v22H84z" fill="#4aa56b" /><path d="M156 210h58c10 0 16 7 16 16h-74z" fill="#6cc58a" /><circle cx="224" cy="232" r="5" fill="#fff3c4" />
        {[[112, 242, 32], [208, 252, 21]].map(([cx, cy, r]) => (
          <g key={cx}><circle cx={cx} cy={cy} r={r} fill="#1b241e" /><motion.g style={{ transformBox: 'fill-box', originX: 0.5, originY: 0.5 }} initial={{ rotate: -1100 }} animate={{ rotate: 0 }} transition={{ duration: 3.4, ease: [0.3, 0.1, 0.3, 1] }}>
            <circle cx={cx} cy={cy} r={r * 0.58} fill="#e0a100" />{[0, 60, 120].map((a) => <rect key={a} x={cx - r * 0.5} y={cy - 2} width={r} height="4" fill="#8a6400" transform={`rotate(${a} ${cx} ${cy})`} />)}</motion.g></g>
        ))}
      </motion.g>
    </svg>
  )
}
