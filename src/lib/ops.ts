// Veri değişiklikleri: her işlem bir "Mutation" üretir; store bunu hem yerelde hem bulutta uygular.
import {
  addDays,
  addMonths,
  diffDays,
  dueDates,
  parts,
  nthDate,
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
  /** Ödemenin (tüm zincirin) bitişi; bkz. chainEnd. */
  end_date: string | null
  card_paid: boolean
  notify: boolean
  note: string | null
}

/** Tek bir tekrarda da farklı olabilen alanlar. */
const ENTRY_FIELDS = ['name', 'amount', 'category_id'] as const
/** Yalnızca şablonda tutulan alanlar. */
const TEMPLATE_FIELDS = ['currency', 'card_paid', 'notify', 'note'] as const

function chainOf(db: Pick<DB, 'series'>, s: Series): Series[] {
  return db.series.filter((x) => x.chain_id === s.chain_id).sort((a, b) => a.start_date.localeCompare(b.start_date))
}

/** Zincirin son parçası: ödeme bölünmüşse asıl bitiş tarihi oradadır (öncekilerinki sadece bölünme yeridir). */
export function chainLast(db: Pick<DB, 'series'>, s: Series): Series {
  const chain = chainOf(db, s)
  return chain[chain.length - 1] ?? s
}
export const chainEnd = (db: Pick<DB, 'series'>, s: Series): string | null => chainLast(db, s).end_date

const byMonth = (s: Pick<Series, 'freq'>) => s.freq === 'monthly' || s.freq === 'yearly'
const dayOf = (d: string) => parts(d)[2]

/** Planlı tarihi `from` → `to` taşınan ödemede, başka bir başlangıç tarihinin yeni hâli ve ayın hedef günü. */
export function shiftStart(freq: Series['freq'], start: string, from: string, to: string): { start: string; day: number } {
  if (from === to) return { start, day: dayOf(start) }
  if (freq === 'weekly') {
    const d = addDays(start, diffDays(to, from))
    return { start: d, day: dayOf(d) }
  }
  const [fy, fm] = parts(from)
  const [ty, tm, day] = parts(to)
  return { start: addMonths(start, ty * 12 + tm - (fy * 12 + fm), day), day }
}

/**
 * Şablonu verilen başlangıçtan itibaren kurar. Başlangıç ayı hedef günden kısaysa (31'indeki ödeme Şubat'ta başlıyorsa)
 * o tekrar ayrı bir parça olur; böylece sonraki aylar 28'ine kaymaz.
 */
function buildPieces(tmpl: Series, id: string, start: string, day: number, end: string | null): Series[] {
  const out: Series[] = []
  const step = Math.max(1, tmpl.interval || 1) * (tmpl.freq === 'yearly' ? 12 : 1)
  let cur = start
  let curId = id
  while (byMonth(tmpl) && dayOf(cur) < day) {
    const next = addMonths(cur, step, day)
    if (end && next > end) break
    out.push({ ...tmpl, id: curId, start_date: cur, end_date: cur })
    cur = next
    curId = uid()
  }
  out.push({ ...tmpl, id: curId, start_date: cur, end_date: tmpl.freq === 'once' ? null : end })
  return out
}

type Slot = { series_id: string; due: string }

/** Parçaların sırayla ilk `limit` tekrarı. */
function slotsOf(pieces: Series[], limit: number): Slot[] {
  const out: Slot[] = []
  for (const p of pieces) {
    for (let n = 0; out.length < limit; n++) {
      const due = nthDate(p, n)
      if (p.end_date && due > p.end_date) break
      out.push({ series_id: p.id, due })
      if (p.freq === 'once') break
    }
  }
  return out
}

export function editOccurrence(db: DB, o: Occurrence, ch: Changes, scope: Scope): Mutation {
  const m = emptyMutation()
  const s = o.series

  // Tek seferlik kalem: kapsam sorusu yok, doğrudan şablonu güncelle.
  if (s.freq === 'once' && ch.freq === 'once') {
    const ns: Series = { ...s, start_date: ch.date, end_date: null, interval: ch.interval }
    for (const f of [...ENTRY_FIELDS, ...TEMPLATE_FIELDS]) (ns as unknown as Record<string, unknown>)[f] = ch[f]
    put(m, 'series', ns)
    if (ch.date !== s.start_date) for (const p of db.payments.filter((p) => p.series_id === s.id)) put(m, 'payments', { ...p, due_date: ch.date })
    for (const e of db.entries.filter((e) => e.series_id === s.id)) del(m, 'entries', e.id)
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

  // Sadece kullanıcının gerçekten değiştirdiği alanlar uygulanır. Karşılaştırma ekranda görünen değerledir:
  // o aya özel tutarı olan bir kayıtta (ör. kart ekstresi) başka bir şey değişirse tutar diğer aylara yayılmaz.
  const patch: Partial<Series> = {}
  let entryChanged = ENTRY_FIELDS.filter((f) => ch[f] !== o[f])
  for (const f of TEMPLATE_FIELDS) if (ch[f] !== s[f]) (patch as Record<string, unknown>)[f] = ch[f]
  const repeatChanged = ch.freq !== s.freq || ch.interval !== s.interval
  const moved = ch.date !== o.date
  const chain = chainOf(db, s)
  const oldEnd = chainEnd(db, s)
  const endChanged = ch.end_date !== oldEnd
  // Hiçbir şey değiştirmeden "sonrakiler/tümü" dendi: bu aya özel değerler diğerlerine de yayılsın isteniyor.
  if (!entryChanged.length && !Object.keys(patch).length && !repeatChanged && !moved && !endChanged)
    entryChanged = ENTRY_FIELDS.filter((f) => ch[f] !== s[f])
  for (const f of entryChanged) (patch as Record<string, unknown>)[f] = ch[f]

  // Etkilenen parçalar. Tekrar düzeni geçmişe uygulanamaz (ödemeler başka aylara kayardı), hep bu kayıttan başlar.
  const segs =
    scope === 'all' && !repeatChanged
      ? chain.map((x) => ({ x, from: x.start_date }))
      : chain.filter((x) => x.id === s.id || x.start_date > s.start_date).map((x) => ({ x, from: x.id === s.id ? o.due : x.start_date }))

  // Bu kayıttan önceki tekrarlar eski şablonda kalır.
  if (segs[0].x.id === s.id && segs[0].from !== s.start_date) put(m, 'series', { ...s, end_date: addDays(o.due, -1) })

  const groups: { old: { x: Series; from: string }[]; pieces: Series[] }[] = []
  if (repeatChanged) {
    const keepsDay = !moved && byMonth(s) && byMonth(ch)
    const day = keepsDay ? dayOf(s.start_date) : dayOf(moved ? ch.date : o.due)
    const tmpl: Series = { ...s, ...patch, freq: ch.freq, interval: ch.interval }
    const id = segs[0].from === s.start_date ? s.id : uid()
    groups.push({ old: segs, pieces: buildPieces(tmpl, id, moved ? ch.date : o.due, day, ch.freq === 'once' ? null : ch.end_date) })
  } else {
    segs.forEach((g, i) => {
      const tmpl: Series = { ...g.x, ...patch }
      const id = g.from === g.x.start_date ? g.x.id : uid()
      const to = moved ? shiftStart(s.freq, g.from, o.due, ch.date) : { start: g.from, day: byMonth(g.x) ? dayOf(g.x.start_date) : dayOf(g.from) }
      // Gün değişince tekrar (taksit) sayısı aynı kalsın: bitişi de yeni takvime taşı.
      let end = g.x.end_date
      if (end && moved) {
        const count = dueDates(g.x, g.from, end).length
        end = count > 0 ? (slotsOf(buildPieces(tmpl, id, to.start, to.day, null), count).at(-1)?.due ?? end) : end
      }
      if (endChanged) {
        if (i === segs.length - 1) end = ch.end_date
        else if (ch.end_date && end && ch.end_date < end) end = ch.end_date
        // Yeni bitişten sonra başlayan parça artık yok.
        if (ch.end_date && to.start > ch.end_date) {
          groups.push({ old: [g], pieces: [] })
          return
        }
      }
      groups.push({ old: [g], pieces: buildPieces(tmpl, id, to.start, to.day, end) })
    })
  }

  for (const g of groups) {
    for (const p of g.pieces) put(m, 'series', p)
    for (const { x, from } of g.old) if (from === x.start_date && !g.pieces.some((p) => p.id === x.id)) del(m, 'series', x.id)
    moveRecords(m, db, g.old, g.pieces, { entryChanged, amount: ch.amount, dropDates: moved || repeatChanged })
  }
  return m
}

/** Eski tekrarlardaki ödeme ve istisnaları yeni parçalarda aynı sıradaki tekrara taşır. */
function moveRecords(
  m: Mutation,
  db: DB,
  old: { x: Series; from: string }[],
  pieces: Series[],
  opts: { entryChanged: readonly (typeof ENTRY_FIELDS)[number][]; amount: number; dropDates: boolean },
) {
  const slots: (Slot & { x: Series })[] = []
  for (const { x, from } of old) {
    const dues = [...db.payments, ...db.entries].filter((r) => r.series_id === x.id && r.due_date >= from).map((r) => r.due_date)
    // Sonsuz parçada son kayda kadar bakmak yeter.
    const until = x.freq === 'once' ? x.start_date : (x.end_date ?? dues.reduce((a, d) => (d > a ? d : a), from))
    for (const { due } of dueDates(x, from, until)) slots.push({ series_id: x.id, due, x })
  }
  const next = slotsOf(pieces, slots.length)
  slots.forEach((slot, i) => {
    const to = next[i]
    const entry = db.entries.find((e) => e.series_id === slot.series_id && e.due_date === slot.due)
    const pays = db.payments.filter((p) => p.series_id === slot.series_id && p.due_date === slot.due)
    if (!to) {
      if (entry) del(m, 'entries', entry.id)
      for (const p of pays) del(m, 'payments', p.id)
      return
    }
    // Tek ödemeyle tam ödenmiş tekrar, tutar değişince de ödendi olarak kalsın.
    const oldAmount = entry?.amount ?? slot.x.amount
    const full = opts.entryChanged.includes('amount') && pays.length === 1 && Math.abs(pays[0].amount - oldAmount) < 0.005
    for (const p of pays) {
      const np: Payment = { ...p, series_id: to.series_id, due_date: to.due, amount: full ? opts.amount : p.amount }
      if (np.series_id !== p.series_id || np.due_date !== p.due_date || np.amount !== p.amount) put(m, 'payments', np)
    }
    if (!entry) return
    const ne: Entry = { ...entry, series_id: to.series_id, due_date: to.due }
    if (!entry.skipped) {
      for (const f of opts.entryChanged) (ne as unknown as Record<string, unknown>)[f] = null
      if (opts.dropDates) ne.date = null
      if (ne.amount === null && ne.name === null && ne.category_id === null && ne.date === null) return del(m, 'entries', entry.id)
    }
    if (JSON.stringify(ne) !== JSON.stringify(entry)) put(m, 'entries', ne)
  })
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

/**
 * Yedekten geri yükleme iki adımdır: önce yedektekiler yazılır, sonra yedekte olmayanlar silinir.
 * Böylece arada bağlantı kopsa bile hiçbir kayıt eksik kalmaz.
 */
export function restoreMutations(cur: DB, incoming: DB): { add: Mutation; clean: Mutation } {
  // Aynı tekrarın istisnası iki farklı kimlikle duramaz: yedekteki, mevcut satırın yerine geçsin.
  const key = (e: Entry) => `${e.series_id}|${e.due_date}`
  const curEntry = new Map(cur.entries.map((e) => [key(e), e.id]))
  const taken = new Set(incoming.entries.map((e) => e.id))
  const entries = incoming.entries.map((e) => {
    const id = curEntry.get(key(e))
    return id && !taken.has(id) ? { ...e, id } : e
  })
  const add = emptyMutation()
  add.upsert = { categories: incoming.categories, series: incoming.series, entries, payments: incoming.payments, savings: incoming.savings }
  const clean = emptyMutation()
  for (const t of ['payments', 'entries', 'savings', 'series', 'categories'] as const) {
    const keep = new Set((add.upsert[t] as Row[]).map((r) => r.id))
    clean.remove[t] = (cur[t] as Row[]).filter((r) => !keep.has(r.id)).map((r) => r.id)
  }
  return { add, clean }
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
