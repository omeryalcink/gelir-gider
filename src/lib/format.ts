import type { Asset, Currency } from '../shared/core'

const nf = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
const nf2 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const nf3 = new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 3 })

export const CURRENCIES: { code: Currency; label: string; flag: string }[] = [
  { code: 'TRY', label: 'Türk Lirası', flag: '🇹🇷' },
  { code: 'USD', label: 'Dolar', flag: '🇺🇸' },
  { code: 'EUR', label: 'Euro', flag: '🇪🇺' },
  { code: 'GBP', label: 'Sterlin', flag: '🇬🇧' },
]

export const ASSETS: { code: Asset; label: string; unit: string }[] = [
  { code: 'TRY', label: 'Türk Lirası', unit: '₺' },
  { code: 'USD', label: 'Dolar', unit: '$' },
  { code: 'EUR', label: 'Euro', unit: '€' },
  { code: 'XAU', label: 'Gram Altın', unit: 'g' },
]

const SYM: Record<Currency, string> = { TRY: '₺', USD: '$', EUR: '€', GBP: '£' }

export function money(n: number, cur: Currency = 'TRY', opts: { hidden?: boolean; decimals?: boolean } = {}): string {
  if (opts.hidden) return cur === 'TRY' ? '•••₺' : SYM[cur] + '•••'
  if (!isFinite(n)) return '—'
  const neg = n < 0
  const body = (opts.decimals ? nf2 : nf).format(Math.abs(n))
  const s = cur === 'TRY' ? `${body}₺` : `${SYM[cur]}${body}`
  return neg ? `-${s}` : s
}

export function assetAmount(n: number, a: Asset, hidden = false): string {
  if (hidden) return '•••'
  if (a === 'XAU') return `${nf3.format(n)} g`
  return money(n, a)
}

export function num(n: number): string {
  return nf.format(n)
}

/** "1.250,50" veya "1250.5" gibi girişleri sayıya çevirir. */
export function parseAmount(s: string): number {
  const t = s.trim().replace(/\s/g, '').replace(/[₺$€£]/g, '')
  if (!t) return NaN
  let v = t
  if (v.includes(',')) v = v.replace(/\./g, '').replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(v)) v = v.replace(/\./g, '')
  return Number(v)
}

export function amountInput(n: number | null | undefined): string {
  if (n === null || n === undefined || !isFinite(n)) return ''
  return String(Math.round(n * 1000) / 1000).replace('.', ',')
}

const dShort = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const dLong = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
const mShort = new Intl.DateTimeFormat('tr-TR', { month: 'short', timeZone: 'UTC' })
const mLong = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const wd = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: 'UTC' })

const toDate = (s: string) => new Date(s + 'T00:00:00Z')
const cap = (s: string) => s.charAt(0).toLocaleUpperCase('tr-TR') + s.slice(1)

export const fmtDay = (s: string) => dShort.format(toDate(s))
export const fmtDate = (s: string) => dLong.format(toDate(s))
export const fmtMonthShort = (s: string) => cap(mShort.format(toDate(s)).replace('.', ''))
export const fmtMonth = (s: string) => `${fmtMonthShort(s)} ${s.slice(0, 4)}`
export const fmtMonthLong = (s: string) => cap(mLong.format(toDate(s)))
export const fmtWeekday = (s: string) => cap(wd.format(toDate(s)))

export function freqLabel(freq: string, interval: number): string {
  if (freq === 'once') return 'Tek sefer'
  const n = interval > 1 ? `${interval} ` : ''
  if (freq === 'weekly') return interval > 1 ? `Her ${n}haftada bir` : 'Her hafta'
  if (freq === 'monthly') return interval > 1 ? `Her ${n}ayda bir` : 'Her ay'
  return interval > 1 ? `Her ${n}yılda bir` : 'Her yıl'
}
