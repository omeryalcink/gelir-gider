// Veri değişiklikleri: her işlem bir "Mutation" üretir; store bunu hem yerelde hem bulutta uygular.
import {
  addDays,
  daysInMonth,
  diffDays,
  dueDates,
  parts,
  ymd,
  nthDate,
  occKey,
  type Category,
  type DB,
  type Entry,
  type Occurrence,
  type Payment,
  type Saving,
  type Series,
} from '../shared/core'

export type Table = 'categories' | 'series' | 'entries' | 'payments' | 'savings'
export type Row = Category | Series | Entry | Payment | Saving

export interface Mutation {
  upsert: Partial<Record<Table, Row[]>>
  remove: Partial<Record<Table, string[]>>
}

export const uid = () => crypto.randomUUID()

export function emptyMutation(): Mutation {
  return { upsert: {}, remove: {} }
}

function put(m: Mutation, t: Table, ...rows: Row[]) {
  const list = (m.upsert[t] ??= [])
  for (const r of rows) {
    const i = list.findIndex((x) => x.id === r.id)
    if (i >= 0) list[i] = r
    else list.push(r)
  }
}

function del(m: Mutation, t: Table, ...ids: string[]) {
  const list = (m.remove[t] ??= [])
  for (const id of ids) if (!list.includes(id)) list.push(id)
  const up = m.upsert[t]
  if (up) m.upsert[t] = up.filter((r) => !ids.includes(r.id))
}

export function applyMutation(db: DB, m: Mutation): DB {
  const next = { ...db } as DB
  for (const t of Object.keys(m.remove) as Table[]) {
    const ids = new Set(m.remove[t])
    ;(next as unknown as Record<Table, Row[]>)[t] = (next[t] as Row[]).filter((r) => !ids.has(r.id))
  }
  for (const t of Object.keys(m.upsert) as Table[]) {
    const rows = m.upsert[t]!
    const map = new Map((next[t] as Row[]).map((r) => [r.id, r]))
    for (const r of rows) map.set(r.id, r)
    ;(next as unknown as Record<Table, Row[]>)[t] = [...map.values()]
  }
  return next
}

// ---------- Ekleme ----------

export interface SeriesInput {
  kind: Series['kind']
  name: string
  amount: number
  currency: Series['currency']
  category_id: string | null
  start_date: string
  end_date: string | null
  freq: Series['freq']
  interval: number
  card_paid: boolean
  notify: boolean
  note: string | null
}

export function addSeries(input: SeriesInput, paidNow: boolean): Mutation {
  const m = emptyMutation()
  const id = uid()
  const s: Series = { ...input, id, chain_id: id }
  put(m, 'series', s)
  if (paidNow && !s.card_paid) {
    put(m, 'payments', { id: uid(), series_id: id, due_date: s.start_date, amount: s.amount, paid_on: s.start_date })
  }
  return m
}

// ---------- Ödeme ----------

export function togglePaid(o: Occurrence, today: string): Mutation {
  const m = emptyMutation()
  if (o.status === 'paid') {
    del(m, 'payments', ...o.payments.map((p) => p.id))
  } else if (o.remaining > 0 || o.payments.length === 0) {
    put(m, 'payments', {
      id: uid(),
      series_id: o.series.id,
      due_date: o.due,
      amount: o.remaining > 0 ? o.remaining : o.amount,
      // Geçmiş bir kalemi işaretlerken ödeme tarihi kalemin tarihi olur (geçmişi doldururken doğal), yoksa bugün.
      paid_on: o.date < today ? o.date : today,
    })
  }
  return m
}

export function addPayment(o: Occurrence, amount: number, paidOn: string): Mutation {
  const m = emptyMutation()
  put(m, 'payments', { id: uid(), series_id: o.series.id, due_date: o.due, amount, paid_on: paidOn })
  return m
}

export function removePayment(id: string): Mutation {
  const m = emptyMutation()
  del(m, 'payments', id)
  return m
}

// ---------- Düzenleme ----------

export type Scope = 'this' | 'future' | 'all'

export interface Changes {
  name: string
  amount: number
  currency: Series['currency']
  category_id: string | null
  date: string
  freq: Series['freq']
  interval: number
  end_date: string | null
  card_paid: boolean
  notify: boolean
  note: string | null
}

const SERIES_FIELDS = ['name', 'amount', 'currency', 'category_id', 'freq', 'interval', 'card_paid', 'notify', 'note'] as const

function chainOf(db: DB, s: Series): Series[] {
  return db.series.filter((x) => x.chain_id === s.chain_id).sort((a, b) => a.start_date.localeCompare(b.start_date))
}

/** Eski şablondaki kayıtları (ödeme/istisna) yeni şablonda aynı sıradaki tekrara taşır. */
function rekey(
  m: Mutation,
  db: DB,
  oldS: Series,
  newS: Series,
  fromDue: string,
  opts: { keepEntries: boolean },
) {
  const recs = [
    ...db.payments.filter((p) => p.series_id === oldS.id && p.due_date >= fromDue).map((p) => ({ t: 'payments' as const, r: p })),
    ...db.entries.filter((e) => e.series_id === oldS.id && e.due_date >= fromDue).map((e) => ({ t: 'entries' as const, r: e })),
  ]
  if (!recs.length) return
  const maxDue = recs.reduce((a, x) => (x.r.due_date > a ? x.r.due_date : a), fromDue)
  const oldDates = dueDates({ ...oldS, end_date: null }, fromDue, maxDue).map((d) => d.due)
  for (const { t, r } of recs) {
    const i = oldDates.indexOf(r.due_date)
    if (t === 'entries' && !opts.keepEntries && !(r as Entry).skipped) {
      del(m, 'entries', r.id)
      continue
    }
    if (i < 0) {
      del(m, t, r.id)
      continue
    }
    const newDue = nthDate(newS, i)
    if (newS.end_date && newDue > newS.end_date) {
      del(m, t, r.id)
      continue
    }
    put(m, t, { ...r, series_id: newS.id, due_date: newDue } as Row)
  }
}

export function editOccurrence(db: DB, o: Occurrence, ch: Changes, scope: Scope): Mutation {
  const m = emptyMutation()
  const s = o.series

  // Tek seferlik kalem: kapsam sorusu yok, doğrudan şablonu güncelle.
  if (s.freq === 'once' && ch.freq === 'once') {
    const ns: Series = { ...s, ...pick(ch), start_date: ch.date, end_date: null }
    put(m, 'series', ns)
    if (ch.date !== s.start_date) rekeyOnce(m, db, s, ch.date)
    if (o.entry) del(m, 'entries', o.entry.id)
    fixFullPayments(m, o, ch.amount)
    return m
  }

  if (scope === 'this') {
    const e: Entry = {
      id: o.entry?.id ?? uid(),
      series_id: s.id,
      due_date: o.due,
      date: ch.date !== o.due ? ch.date : null,
      amount: ch.amount !== s.amount ? ch.amount : null,
      name: ch.name !== s.name ? ch.name : null,
      category_id: ch.category_id !== s.category_id ? ch.category_id : null,
      skipped: false,
    }
    if (e.date === null && e.amount === null && e.name === null && e.category_id === null) {
      if (o.entry) del(m, 'entries', o.entry.id)
    } else put(m, 'entries', e)
    fixFullPayments(m, o, ch.amount)
    return m
  }

  if (scope === 'future') {
    const start = ch.date !== o.date ? ch.date : o.due
    const later = chainOf(db, s).filter((x) => x.start_date > s.start_date)
    // Bu şablonun ilk tekrarıysa bölmeye gerek yok.
    if (o.due === s.start_date) {
      const ns: Series = { ...s, ...pick(ch), start_date: start, end_date: ch.end_date }
      put(m, 'series', ns)
      rekey(m, db, s, ns, o.due, { keepEntries: false })
    } else {
      const ns: Series = { ...s, ...pick(ch), id: uid(), start_date: start, end_date: ch.end_date }
      put(m, 'series', { ...s, end_date: addDays(o.due, -1) }, ns)
      rekey(m, db, s, ns, o.due, { keepEntries: false })
    }
    // Daha sonraki bölünmüş parçalar da yeni değerleri alır.
    for (const x of later) put(m, 'series', { ...x, ...pick(ch), start_date: x.start_date, end_date: x.end_date })
    fixFullPayments(m, o, ch.amount)
    return m
  }

  // scope === 'all'
  const chain = chainOf(db, s)
  const changed = SERIES_FIELDS.filter((f) => ch[f] !== s[f])
  const shift = ch.date !== o.date ? ch.date : null
  for (let i = 0; i < chain.length; i++) {
    const x = chain[i]
    const ns: Series = { ...x }
    for (const f of changed) (ns as unknown as Record<string, unknown>)[f] = ch[f]
    if (shift) {
      // Ödeme gününü tüm şablonlarda kaydır: haftalıkta gün farkı kadar, aylık/yıllıkta ayın günü olarak.
      if (x.freq === 'weekly') ns.start_date = addDays(x.start_date, diffDays(shift, o.due))
      else {
        const [y, mo] = parts(x.start_date)
        ns.start_date = ymd(y, mo, Math.min(parts(shift)[2], daysInMonth(y, mo)))
      }
    }
    if (i === chain.length - 1) ns.end_date = ch.end_date
    put(m, 'series', ns)
    if (shift || changed.includes('freq') || changed.includes('interval')) {
      rekey(m, db, x, ns, x.start_date, { keepEntries: true })
    }
    // Değiştirilen alanların tekil istisnalarını temizle.
    for (const e of db.entries.filter((e) => e.series_id === x.id && !e.skipped)) {
      const ne: Entry = { ...e }
      if (changed.includes('amount')) ne.amount = null
      if (changed.includes('name')) ne.name = null
      if (changed.includes('category_id')) ne.category_id = null
      if (shift) ne.date = null
      if (ne.amount === null && ne.name === null && ne.category_id === null && ne.date === null) del(m, 'entries', e.id)
      else put(m, 'entries', ne)
    }
    // Tam ödenmiş tekrarların ödeme tutarını da yeni tutara çek.
    if (changed.includes('amount')) {
      const byOcc = new Map<string, Payment[]>()
      for (const p of db.payments.filter((p) => p.series_id === x.id)) {
        const k = occKey(p.series_id, p.due_date)
        byOcc.set(k, [...(byOcc.get(k) ?? []), p])
      }
      for (const list of byOcc.values()) {
        if (list.length === 1 && Math.abs(list[0].amount - x.amount) < 0.005) {
          const cur = (m.upsert.payments as Payment[] | undefined)?.find((p) => p.id === list[0].id) ?? list[0]
          put(m, 'payments', { ...cur, amount: ch.amount })
        }
      }
    }
  }
  return m
}

function pick(ch: Changes): Partial<Series> {
  const out: Partial<Series> = {}
  for (const f of SERIES_FIELDS) (out as Record<string, unknown>)[f] = ch[f]
  return out
}

function rekeyOnce(m: Mutation, db: DB, s: Series, newDate: string) {
  for (const p of db.payments.filter((p) => p.series_id === s.id)) put(m, 'payments', { ...p, due_date: newDate })
  for (const e of db.entries.filter((e) => e.series_id === s.id)) del(m, 'entries', e.id)
}

/** Tek ödemeyle tam ödenmiş bir tekrarın tutarı değişirse ödeme de değişsin (ödendi olarak kalsın). */
function fixFullPayments(m: Mutation, o: Occurrence, newAmount: number) {
  if (o.status === 'paid' && o.payments.length === 1 && newAmount !== o.amount) {
    const p = (m.upsert.payments as Payment[] | undefined)?.find((x) => x.id === o.payments[0].id) ?? o.payments[0]
    put(m, 'payments', { ...p, amount: newAmount })
  }
}

// ---------- Silme ----------

export function deleteOccurrence(db: DB, o: Occurrence, scope: Scope): Mutation {
  const m = emptyMutation()
  const s = o.series
  const dropSeries = (x: Series, fromDue?: string) => {
    for (const p of db.payments.filter((p) => p.series_id === x.id && (!fromDue || p.due_date >= fromDue))) del(m, 'payments', p.id)
    for (const e of db.entries.filter((e) => e.series_id === x.id && (!fromDue || e.due_date >= fromDue))) del(m, 'entries', e.id)
    if (!fromDue) del(m, 'series', x.id)
  }
  if (s.freq === 'once' || scope === 'all') {
    for (const x of s.freq === 'once' ? [s] : chainOf(db, s)) dropSeries(x)
    return m
  }
  if (scope === 'this') {
    for (const p of o.payments) del(m, 'payments', p.id)
    put(m, 'entries', {
      id: o.entry?.id ?? uid(),
      series_id: s.id,
      due_date: o.due,
      date: null,
      amount: null,
      name: null,
      category_id: null,
      skipped: true,
    })
    return m
  }
  // future
  for (const x of chainOf(db, s).filter((x) => x.start_date > s.start_date)) dropSeries(x)
  if (o.due === s.start_date) dropSeries(s)
  else {
    dropSeries(s, o.due)
    put(m, 'series', { ...s, end_date: addDays(o.due, -1) })
  }
  return m
}

// ---------- Kategoriler, birikim ----------

export function upsertRow(t: Table, row: Row): Mutation {
  const m = emptyMutation()
  put(m, t, row)
  return m
}

export function removeRow(t: Table, id: string): Mutation {
  const m = emptyMutation()
  del(m, t, id)
  return m
}

export function deleteCategory(db: DB, id: string, fallbackId: string | null): Mutation {
  const m = emptyMutation()
  for (const s of db.series.filter((s) => s.category_id === id)) put(m, 'series', { ...s, category_id: fallbackId })
  for (const e of db.entries.filter((e) => e.category_id === id)) put(m, 'entries', { ...e, category_id: null })
  del(m, 'categories', id)
  return m
}

export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { kind: 'expense', name: 'Abonelikler', color: '#EC4899', sort: 1 },
  { kind: 'expense', name: 'Faturalar', color: '#22C55E', sort: 2 },
  { kind: 'expense', name: 'Kredi Kartı', color: '#8B5CF6', sort: 3 },
  { kind: 'expense', name: 'Ev', color: '#F97316', sort: 4 },
  { kind: 'expense', name: 'Ulaşım', color: '#EAB308', sort: 5 },
  { kind: 'expense', name: 'Borç', color: '#64748B', sort: 6 },
  { kind: 'expense', name: 'Diğer', color: '#6B7280', sort: 99 },
  { kind: 'income', name: 'Maaş', color: '#F59E0B', sort: 1 },
  { kind: 'income', name: 'Serbest İş', color: '#06B6D4', sort: 2 },
  { kind: 'income', name: 'Bonus', color: '#22C55E', sort: 3 },
  { kind: 'income', name: 'Diğer', color: '#6B7280', sort: 99 },
]
