// English is the key, Hindi comes from hi.json. A text with no Hindi yet stays in English instead of breaking the page.
import { createElement, Fragment, type ReactNode } from 'react'
import hi from './hi.json'
import i18n from './i18n'

const HI: Record<string, string> = { ...hi.screens, ...hi.words, ...hi.server }
/** Machines and work the owner added later bring their own Hindi name. */
const added = new Map<string, string>()
export const learn = (list: { name: string; name_hi: string }[]) => list.forEach((x) => { if (!HI[x.name]) { HI[x.name] = x.name_hi; added.set(x.name, x.name_hi) } })
export const isHindi = () => i18n.language === 'hi'
const pick = (text: string) => (isHindi() && HI[text]) || text
const word = (a: unknown) => a === null || a === undefined || a === false ? '' : typeof a === 'string' ? say(a) ?? '' : a

/** tr('Ticket {0}', 14) gives "Ticket 14" or "टोकन 14". */
export const tr = (text: string, ...args: unknown[]) => pick(text).replace(/\{(\d)\}/g, (_, i) => String(word(args[Number(i)])))

/** The same for texts that hold a link, an icon or bold words. */
export const trx = (text: string, ...args: ReactNode[]): ReactNode => createElement(Fragment, null, ...pick(text).split(/(\{\d\})/).map((p) => /^\{\d\}$/.test(p) ? word(args[Number(p[1])]) as ReactNode : p))

/** Texts made by the server, such as an error or a line on a bill: "Only ₹500 is left on this bill." finds "Only ₹{0} is left on this bill." */
const patterns = Object.keys(hi.server).filter((k) => k.includes('{0}')).sort((a, b) => b.length - a.length).map((k) => {
  const order: number[] = [], parts = k.split(/(\{\d\})/).map((p) => /^\{\d\}$/.test(p) ? (order.push(Number(p[1])), '(.+?)') : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  return { k, order, re: new RegExp(`^${parts.join('')}$`) }
})
export function say(text: string): string
export function say(text: string | null | undefined): string | undefined
export function say(text: string | null | undefined): string | undefined {
  if (!text || !isHindi() || HI[text]) return text ? pick(text) : undefined
  for (const { k, order, re } of patterns) {
    const m = text.match(re)
    if (m) { const a: string[] = []; order.forEach((n, i) => { a[n] = say(m[i + 1]) }); return tr(k, ...a) }
  }
  for (const [name, name_hi] of added) if (text.startsWith(name) && /^[ ,]/.test(text.slice(name.length))) return name_hi + text.slice(name.length)        // "Potato planter P1"
  return text
}
