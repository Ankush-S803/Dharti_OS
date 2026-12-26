import type { ReactNode } from 'react'

export const axis = { stroke: 'var(--line)', tick: { fill: 'var(--mute)', fontSize: 13 }, tickLine: false } as const
export function Tip({ title, rows }: { title: ReactNode; rows: [string, string, string?][] }) {
  return (
    <div className="rounded-xl border bg-card px-3.5 py-2.5 text-ink shadow-xl"><p className="mb-1 font-semibold">{title}</p>
      {rows.map(([name, value, color]) => <p key={name} className="flex items-center gap-2 text-sm"><span className="size-2.5 rounded-[3px]" style={{ background: color ?? 'transparent' }} /><span className="text-mute">{name}</span><span className="num ml-auto pl-4 font-semibold">{value}</span></p>)}
    </div>
  )
}
export const Key = ({ items }: { items: [string, string][] }) => <ul className="flex flex-wrap gap-4 text-sm text-mute">{items.map(([n, c]) => <li key={n} className="flex items-center gap-1.5"><span className="size-3 rounded-[4px]" style={{ background: c }} />{n}</li>)}</ul>
