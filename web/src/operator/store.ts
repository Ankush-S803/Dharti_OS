// The operator's phone memory. Every tap is saved here first, then sent when there is signal.
import Dexie, { type EntityTable } from 'dexie'
import { api, ApiError, newId } from '@/lib/api'
import type { Slot } from '@/lib/use'

export type Pause = { reason: string; minutes: number; billable: boolean }
export type Job = {
  booking_id: number; ticket_no: number; status: string; start: string; end: string; service: string; service_hi: string; unit: string; rate: number; slot: Slot; farmer: string; phone: string; village: string; village_hi: string
  lat: number; lng: number; field: string; area_acres: number; crop: string; machines: { id: number; name: string; kind: string }[]; engine_id: number; meter: number; started_at: string | null; meter_start: number | null; meter_end: number | null
  done_acres: number | null; ended_at: string | null; pauses: Pause[]
}
export type Action = { id: string; seq?: number; user: number; at: string; type: 'start' | 'pause' | 'finish' | 'confirm' | 'diesel' | 'breakdown'; booking_id?: number; error?: string; body: Record<string, any> }

const db = new Dexie('dharti-operator') as Dexie & { jobs: EntityTable<Job & { user: number }, 'booking_id'>; actions: EntityTable<Action, 'seq'> }
db.version(1).stores({ jobs: 'booking_id, user', actions: '++seq, id, user, booking_id' })
export { db }

let running: Promise<void> | null = null
/** Send what is waiting, oldest first, then fetch the job list again. Only one run at a time. */
export const sync = (user: number) => (running ??= run(user).finally(() => { running = null }))

async function run(user: number) {
  for (;;) {
    const waiting = (await db.actions.where({ user }).sortBy('seq')).filter((a) => !a.error).slice(0, 6)       // photos are large, so small batches
    if (!waiting.length) break
    const { results } = await api<{ results: { id: string; ok: boolean; error: string | null }[] }>('/sync', { actions: waiting.map((a) => ({ id: a.id, at: a.at, type: a.type, ...(a.booking_id && { booking_id: a.booking_id }), ...a.body })) })
    const fresh = await api<{ jobs: Job[] }>('/operator/jobs')
    await db.transaction('rw', db.actions, db.jobs, async () => {
      for (const r of results) {
        const a = waiting.find((x) => x.id === r.id)!
        if (r.ok) await db.actions.delete(a.seq!)
        else await db.actions.update(a.seq!, { error: r.error ?? 'Not accepted' })
      }
      await keep(user, fresh.jobs)
    })
  }
  const { jobs } = await api<{ jobs: Job[] }>('/operator/jobs')
  await db.transaction('rw', db.jobs, () => keep(user, jobs))
}
async function keep(user: number, jobs: Job[]) {
  await db.jobs.clear()
  await db.jobs.bulkPut(jobs.map((j) => ({ ...j, user })))
}

export async function record(user: number, type: Action['type'], booking_id: number | undefined, body: Record<string, any>) {
  await db.actions.add({ id: newId(), user, at: new Date().toISOString(), type, booking_id, body })
  sync(user).catch((e) => { if (!(e instanceof ApiError)) throw e })          // no signal: it stays saved and goes later
}

/** What the screen shows: the server's last word plus everything still waiting on this phone. */
export function merge(jobs: Job[], actions: Action[]): Job[] {
  const meters = new Map<number, number>()
  return jobs.toSorted((a, b) => a.start.localeCompare(b.start)).map((old) => {
    const j = { ...old, pauses: [...old.pauses] }
    j.meter = Math.max(j.meter, meters.get(j.engine_id) ?? 0)
    for (const a of actions) {
      if (a.booking_id !== j.booking_id || a.error) continue
      if (a.type === 'start' && !j.started_at) Object.assign(j, { status: 'in_progress', started_at: a.at, meter_start: a.body.meter })
      if (a.type === 'pause') j.pauses.push({ reason: a.body.reason, minutes: a.body.minutes, billable: a.body.reason === 'farmer' })
      if (a.type === 'finish') Object.assign(j, { ended_at: a.at, meter_end: a.body.meter, done_acres: a.body.area })
      if (a.type === 'confirm') j.status = 'done'
    }
    if (j.meter_end) meters.set(j.engine_id, Math.max(meters.get(j.engine_id) ?? 0, j.meter_end))
    return j
  })
}

const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
/** The same rule as backend/app/services/money.py, so the farmer sees the amount before signing. */
export function estimate(j: Job) {
  const free = j.pauses.filter((p) => !p.billable).reduce((s, p) => s + p.minutes, 0)
  const qty = j.unit === 'hour' ? round(Math.max(0, (j.meter_end ?? 0) - (j.meter_start ?? 0) - free / 60)) : j.done_acres ?? 0
  return { qty, total: round(qty * j.rate) }
}
