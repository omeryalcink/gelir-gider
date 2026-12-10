// Saf (bağımlılıksız) çekirdek: tipler, tarih yardımcıları ve tekrar hesabı.
// Bu dosya bildirim sunucusu (supabase/functions/_shared) tarafından da kullanılır,
// o yüzden içine başka dosyadan import EKLEMEYİN.

export type Kind = 'expense' | 'income'
export type Freq = 'once' | 'weekly' | 'monthly' | 'yearly'
export type Currency = 'TRY' | 'USD' | 'EUR' | 'GBP'
export type Asset = 'TRY' | 'USD' | 'EUR' | 'XAU'

export interface Category {
  id: string
  kind: Kind
  name: string
  color: string
  sort: number
}

/** Şablon: tek seferlik ya da tekrarlayan bir gelir/gider tanımı. */
export interface Series {
  id: string
  /** "Bu ve sonrakiler" düzenlemesinde şablon bölünür; aynı zincirdeki şablonlar aynı ödemenin devamıdır. */
  chain_id: string
  kind: Kind
  name: string
  category_id: string | null
  currency: Currency
  amount: number
  start_date: string
  end_date: string | null
  freq: Freq
  interval: number
  card_paid: boolean
  notify: boolean
  note: string | null
  created_at?: string
}

/** Tek bir tekrarın şablondan farklı olan değerleri (veya atlanması). */
export interface Entry {
  id: string
  series_id: string
  due_date: string
  date: string | null
  amount: number | null
  name: string | null
  category_id: string | null
  skipped: boolean
}

export interface Payment {
  id: string
  series_id: string
  due_date: string
  amount: number
  paid_on: string
}

export interface Saving {
  id: string
  asset: Asset
  /** Pozitif: birikime giriş, negatif: çıkış. Altın için gram. */
  amount: number
  date: string
  /** O tarihteki 1 birimin TL karşılığı. */
  rate: number
  note: string | null
}

export interface Settings {
  notify_enabled: boolean
  notify_time: string
  days_before: number
  repeat_enabled: boolean
  repeat_hours: number
  repeat_until: string
  /** Günü geçen giderler kaç günde bir hatırlatılsın (0: hiç). */
  overdue_expense_every: number
  /** Günü geçen gelirler kaç günde bir hatırlatılsın (0: hiç). */
  overdue_income_every: number
  timezone: string
  theme: 'system' | 'dark' | 'light'
}

export const DEFAULT_SETTINGS: Settings = {
  notify_enabled: true,
  notify_time: '15:00',
  days_before: 0,
  repeat_enabled: true,
  repeat_hours: 2,
  repeat_until: '21:00',
  overdue_expense_every: 1,
  overdue_income_every: 3,
  timezone: 'Europe/Istanbul',
  theme: 'system',
}

export interface DB {
  categories: Category[]
  series: Series[]
  entries: Entry[]
  payments: Payment[]
  savings: Saving[]
  settings: Settings
}

export type Status = 'paid' | 'partial' | 'unpaid' | 'card'

export interface Occurrence {
  key: string
  series: Series
  due: string
  date: string
  name: string
  amount: number
  category_id: string | null
  currency: Currency
  kind: Kind
  entry: Entry | null
  payments: Payment[]
  paid: number
  remaining: number
  status: Status
  /** 1'den başlayan sıra (zincir içinde), sonlu ödemelerde toplam adet. */
  index: number
  total: number | null
}

// ---------- Tarih yardımcıları (YYYY-MM-DD, saat dilimi bağımsız) ----------

const pad = (n: number) => String(n).padStart(2, '0')

export function ymd(y: number, m: number, d: number): string {
  return `${y}-${pad(m)}-${pad(d)}`
}

export function parts(s: string): [number, number, number] {
  return [Number(s.slice(0, 4)), Number(s.slice(5, 7)), Number(s.slice(8, 10))]
}

export function daysInMonth(y: number, m: number): number {
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function addDays(s: string, n: number): string {
  const [y, m, d] = parts(s)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  return ymd(t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate())
}

export function diffDays(a: string, b: string): number {
  const [y1, m1, d1] = parts(a)
  const [y2, m2, d2] = parts(b)
  return Math.round((Date.UTC(y1, m1 - 1, d1) - Date.UTC(y2, m2 - 1, d2)) / 86400000)
}

/** Başlangıç gününü koruyarak ay ekler; ay kısaysa son güne sabitler (31 → 30/28). */
export function addMonths(s: string, k: number, anchorDay?: number): string {
  const [y, m, d] = parts(s)
  const total = y * 12 + (m - 1) + k
  const ny = Math.floor(total / 12)
  const nm = (total % 12) + 1
  return ymd(ny, nm, Math.min(anchorDay ?? d, daysInMonth(ny, nm)))
}

export function monthStart(s: string): string {
  return s.slice(0, 8) + '01'
}

export function monthEnd(s: string): string {
  const [y, m] = parts(s)
  return ymd(y, m, daysInMonth(y, m))
}

export function todayIn(tz: string, now: Date = new Date()): string {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' })
  return f.format(now)
}

/**
 * Bu tarihten önceki ödenmemiş kalemler gecikmiş sayılır.
 * Bildirim saati geçtiyse bugünküler de gecikmiştir (sınır yarın olur), geçmediyse sınır bugündür.
 */
export function lateBefore(tz: string, notifyTime: string, now: Date = new Date()): string {
  const today = todayIn(tz, now)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now)
  return time >= (notifyTime || '00:00').slice(0, 5) ? addDays(today, 1) : today
}

// ---------- Tekrar hesabı ----------

/** n. tekrarın (0'dan başlar) planlanan tarihi. */
export function nthDate(s: Pick<Series, 'start_date' | 'freq' | 'interval'>, n: number): string {
  const iv = Math.max(1, s.interval || 1)
  switch (s.freq) {
    case 'once':
      return s.start_date
    case 'weekly':
      return addDays(s.start_date, 7 * iv * n)
    case 'monthly':
      return addMonths(s.start_date, iv * n)
    case 'yearly':
      return addMonths(s.start_date, 12 * iv * n)
  }
}

/** Şablonun [from, to] aralığına düşen planlı tarihleri ve sıra numaraları. */
export function dueDates(
  s: Pick<Series, 'start_date' | 'end_date' | 'freq' | 'interval'>,
  from: string,
  to: string,
): { due: string; n: number }[] {
  const out: { due: string; n: number }[] = []
  const last = s.end_date && s.end_date < to ? s.end_date : to
  if (s.start_date > last) return out
  if (s.freq === 'once') {
    if (s.start_date >= from) out.push({ due: s.start_date, n: 0 })
    return out
  }
  const iv = Math.max(1, s.interval || 1)
  let n = 0
  if (from > s.start_date) {
    if (s.freq === 'weekly') n = Math.max(0, Math.floor(diffDays(from, s.start_date) / (7 * iv)) - 1)
    else {
      const [fy, fm] = parts(from)
      const [sy, sm] = parts(s.start_date)
      const md = fy * 12 + fm - (sy * 12 + sm)
      n = Math.max(0, Math.floor(md / (s.freq === 'yearly' ? 12 * iv : iv)) - 1)
    }
  }
  for (let guard = 0; guard < 2000; guard++, n++) {
    const d = nthDate(s, n)
    if (d > last) break
    if (d >= from) out.push({ due: d, n })
  }
  return out
}

/** Sonlu şablonda toplam tekrar sayısı. */
export function countDue(s: Pick<Series, 'start_date' | 'end_date' | 'freq' | 'interval'>): number | null {
  if (s.freq === 'once') return 1
  if (!s.end_date) return null
  return dueDates(s, s.start_date, s.end_date).length
}

/** count adet tekrar için bitiş tarihi. */
export function endForCount(s: Pick<Series, 'start_date' | 'freq' | 'interval'>, count: number): string {
  return nthDate(s, Math.max(0, count - 1))
}

export interface Indexes {
  entries: Map<string, Entry>
  payments: Map<string, Payment[]>
  chainOffset: Map<string, number>
  chainTotal: Map<string, number | null>
}

export const occKey = (seriesId: string, due: string) => `${seriesId}|${due}`

export function buildIndexes(db: Pick<DB, 'series' | 'entries' | 'payments'>): Indexes {
  const entries = new Map<string, Entry>()
  for (const e of db.entries) entries.set(occKey(e.series_id, e.due_date), e)
  const payments = new Map<string, Payment[]>()
  for (const p of db.payments) {
    const k = occKey(p.series_id, p.due_date)
    const list = payments.get(k)
    if (list) list.push(p)
    else payments.set(k, [p])
  }
  // Zincir içindeki sıra: önceki şablonların tekrar sayısı kadar kaydır.
  const chainOffset = new Map<string, number>()
  const chainTotal = new Map<string, number | null>()
  const chains = new Map<string, Series[]>()
  for (const s of db.series) {
    const list = chains.get(s.chain_id)
    if (list) list.push(s)
    else chains.set(s.chain_id, [s])
  }
  for (const list of chains.values()) {
    list.sort((a, b) => a.start_date.localeCompare(b.start_date))
    let offset = 0
    let finite = true
    for (const s of list) {
      chainOffset.set(s.id, offset)
      const c = countDue(s)
      if (c === null) finite = false
      else offset += c
    }
    for (const s of list) chainTotal.set(s.id, finite ? offset : null)
  }
  return { entries, payments, chainOffset, chainTotal }
}

const EPS = 0.005

export function makeOccurrence(s: Series, due: string, n: number, idx: Indexes): Occurrence | null {
  const k = occKey(s.id, due)
  const entry = idx.entries.get(k) ?? null
  if (entry?.skipped) return null
  const payments = idx.payments.get(k) ?? []
  const amount = entry?.amount ?? s.amount
  const paid = payments.reduce((a, p) => a + p.amount, 0)
  let status: Status
  if (s.card_paid) status = 'card'
  else if (paid >= amount - EPS && (amount > 0 || payments.length > 0)) status = 'paid'
  else if (paid > EPS) status = 'partial'
  else status = 'unpaid'
  return {
    key: k,
    series: s,
    due,
    date: entry?.date ?? due,
    name: entry?.name ?? s.name,
    amount,
    category_id: entry?.category_id ?? s.category_id,
    currency: s.currency,
    kind: s.kind,
    entry,
    payments,
    paid,
    remaining: status === 'card' ? 0 : Math.max(0, amount - paid),
    status,
    index: (idx.chainOffset.get(s.id) ?? 0) + n + 1,
    total: idx.chainTotal.get(s.id) ?? null,
  }
}

/** Gerçekleşme tarihi [from, to] aralığında olan tüm tekrarlar (tarih sırasıyla). */
export function occurrencesBetween(
  db: Pick<DB, 'series' | 'entries' | 'payments'>,
  from: string,
  to: string,
  idx: Indexes = buildIndexes(db),
): Occurrence[] {
  const out: Occurrence[] = []
  // Tarihi elle kaydırılmış tekrarları yakalamak için aralığı genişlet.
  const wideFrom = addDays(from, -62)
  const wideTo = addDays(to, 62)
  for (const s of db.series) {
    for (const { due, n } of dueDates(s, wideFrom, wideTo)) {
      const o = makeOccurrence(s, due, n, idx)
      if (o && o.date >= from && o.date <= to) out.push(o)
    }
  }
  out.sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name, 'tr'))
  return out
}

/** Bir şablonun planlı tarihi verilen tekrarı. */
export function findOccurrence(db: Pick<DB, 'series' | 'entries' | 'payments'>, seriesId: string, due: string): Occurrence | null {
  const s = db.series.find((x) => x.id === seriesId)
  if (!s) return null
  const hit = dueDates(s, due, due)[0]
  if (!hit) return null
  return makeOccurrence(s, due, hit.n, buildIndexes(db))
}

/**
 * Bildirim gönderilmesi gereken ödenmemiş kalemler:
 * gerçekleşme tarihi bugün (+ önceden haber günü) veya geçmiş olanlar.
 */
/** Günü geçmiş kalem bugün hatırlatılsın mı? (her N günde bir; 0 ise hiç) */
export function overdueRemindToday(o: Occurrence, today: string, s: Settings): boolean {
  const every = o.kind === 'expense' ? s.overdue_expense_every : s.overdue_income_every
  if (!every || every < 1) return false
  const late = Math.round((Date.parse(today) - Date.parse(o.date)) / 86400000)
  return late >= 1 && late % every === 0
}

export function pendingReminders(db: DB, today: string): { due: Occurrence[]; overdue: Occurrence[] } {
  const horizon = addDays(today, Math.max(0, db.settings.days_before))
  const list = occurrencesBetween(db, addDays(today, -365), horizon).filter(
    (o) => o.series.notify && (o.status === 'unpaid' || o.status === 'partial'),
  )
  return {
    due: list.filter((o) => o.date >= today),
    overdue: list.filter((o) => o.date < today),
  }
}
