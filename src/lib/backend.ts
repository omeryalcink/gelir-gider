// Verinin nerede saklandığı: bulut (Supabase) veya yerel (sadece bu cihaz).
import { DEFAULT_SETTINGS, type DB, type Settings } from '../shared/core'
import type { Mutation, Row, Table } from './ops'
import { supabase } from './supabase'

export interface Backend {
  mode: 'cloud' | 'local'
  load(): Promise<DB>
  apply(m: Mutation, next: DB): Promise<void>
  saveSettings(s: Settings, next: DB): Promise<void>
}

const TABLES: Table[] = ['categories', 'series', 'entries', 'payments', 'savings']
const UPSERT_ORDER: Table[] = ['categories', 'series', 'entries', 'payments', 'savings']
const REMOVE_ORDER: Table[] = ['payments', 'entries', 'savings', 'series', 'categories']
const NUMERIC: Record<string, string[]> = {
  series: ['amount', 'interval'],
  entries: ['amount'],
  payments: ['amount'],
  savings: ['amount', 'rate'],
  categories: ['sort'],
}

const empty = (): DB => ({ categories: [], series: [], entries: [], payments: [], savings: [], settings: { ...DEFAULT_SETTINGS } })

// ---------- Yerel ----------

const LS_DB = 'gg-db-v1'

export const localBackend: Backend = {
  mode: 'local',
  async load() {
    try {
      const raw = localStorage.getItem(LS_DB)
      if (raw) {
        const db = JSON.parse(raw) as DB
        return { ...empty(), ...db, settings: { ...DEFAULT_SETTINGS, ...db.settings } }
      }
    } catch {
      /* bozuk kayıt: boş başla */
    }
    return empty()
  },
  async apply(_m, next) {
    localStorage.setItem(LS_DB, JSON.stringify(next))
  },
  async saveSettings(_s, next) {
    localStorage.setItem(LS_DB, JSON.stringify(next))
  },
}

// ---------- Bulut ----------

function clean(t: Table, r: Record<string, unknown>): Row {
  const out: Record<string, unknown> = { ...r }
  delete out.user_id
  for (const f of NUMERIC[t] ?? []) if (out[f] !== null && out[f] !== undefined) out[f] = Number(out[f])
  return out as unknown as Row
}

async function selectAll(t: Table): Promise<Row[]> {
  const sb = supabase!
  const rows: Row[] = []
  const page = 1000
  for (let from = 0; ; from += page) {
    const { data, error } = await sb.from(t).select('*').order('id').range(from, from + page - 1)
    if (error) throw error
    rows.push(...(data ?? []).map((r) => clean(t, r)))
    if (!data || data.length < page) break
  }
  return rows
}

export const cloudBackend: Backend = {
  mode: 'cloud',
  async load() {
    const sb = supabase!
    const [lists, settings] = await Promise.all([
      Promise.all(TABLES.map(selectAll)),
      sb.from('settings').select('data').maybeSingle(),
    ])
    if (settings.error) throw settings.error
    const db = empty()
    TABLES.forEach((t, i) => ((db as unknown as Record<Table, Row[]>)[t] = lists[i]))
    db.settings = { ...DEFAULT_SETTINGS, ...((settings.data?.data as Partial<Settings>) ?? {}) }
    return db
  },
  async apply(m) {
    const sb = supabase!
    for (const t of REMOVE_ORDER) {
      const ids = m.remove[t]
      if (ids?.length) {
        const { error } = await sb.from(t).delete().in('id', ids)
        if (error) throw error
      }
    }
    for (const t of UPSERT_ORDER) {
      const rows = m.upsert[t]
      if (rows?.length) {
        const { error } = await sb.from(t).upsert(rows as never[], { onConflict: 'id' })
        if (error) throw error
      }
    }
  },
  async saveSettings(s) {
    const sb = supabase!
    const { data: u } = await sb.auth.getUser()
    if (!u.user) throw new Error('Oturum yok')
    const { error } = await sb.from('settings').upsert({ user_id: u.user.id, data: s }, { onConflict: 'user_id' })
    if (error) throw error
  },
}

export const backend: Backend = supabase ? cloudBackend : localBackend
