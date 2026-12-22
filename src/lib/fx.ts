// Döviz ve altın kurları (ücretsiz, anahtarsız: fawazahmed0/currency-api).
// Her kur "1 birim kaç TL" olarak tutulur. Altın için gram fiyatı (24 ayar, ons/31,1035).
import { useEffect, useReducer } from 'react'
import { diffDays, type Asset, type Currency } from '../shared/core'

export interface Rates {
  date: string
  USD: number
  EUR: number
  GBP: number
  XAU: number
}

const OUNCE_G = 31.1034768
const LS_KEY = 'gg-fx-v1'
const LATEST_TTL = 3 * 60 * 60 * 1000

type CacheEntry = Rates & { fetchedAt: number }
/** Bu kur gerçekten istenen güne mi ait? Kaynakta Mart 2024 öncesi yok; o günler için en yakın diye bugünkü kur gelir. */
export function isRateFor(r: Rates | null, date: string): boolean {
  return !!r && (keyFor(date) === 'latest' || Math.abs(diffDays(r.date, date)) <= 5)
}

/** Günü tutmayan (yedek olarak alınmış) kurlar kalıcı saklanmaz, sonraki açılışta yeniden denenir. */
const keep = (c: Record<string, CacheEntry>) => Object.fromEntries(Object.entries(c).filter(([k, r]) => k === 'latest' || isRateFor(r, k)))

const cache: Record<string, CacheEntry> = (() => {
  try {
    return keep(JSON.parse(localStorage.getItem(LS_KEY) || '{}'))
  } catch {
    return {}
  }
})()
const pending = new Map<string, Promise<Rates | null>>()
const listeners = new Set<() => void>()

function save() {
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(keep(cache)))
  } catch {
    /* dolu olabilir, önemli değil */
  }
}

async function fetchJson(tag: string): Promise<{ date: string; try: Record<string, number> } | null> {
  const urls = [
    `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${tag}/v1/currencies/try.min.json`,
    `https://${tag}.currency-api.pages.dev/v1/currencies/try.min.json`,
  ]
  for (const u of urls) {
    try {
      const r = await fetch(u)
      if (r.ok) return await r.json()
    } catch {
      /* sıradakini dene */
    }
  }
  return null
}

function toRates(j: { date: string; try: Record<string, number> }): Rates {
  const t = j.try
  return {
    date: j.date,
    USD: 1 / t.usd,
    EUR: 1 / t.eur,
    GBP: 1 / t.gbp,
    XAU: 1 / t.xau / OUNCE_G,
  }
}

function todayLocal(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** Tarih bugün veya sonrasıysa güncel kur kullanılır. */
export function keyFor(date: string): string {
  return date >= todayLocal() ? 'latest' : date
}

export function peekRates(date: string): Rates | null {
  const k = keyFor(date)
  const c = cache[k]
  if (c && (k !== 'latest' || Date.now() - c.fetchedAt < LATEST_TTL)) return c
  return null
}

export function getRates(date: string): Promise<Rates | null> {
  const k = keyFor(date)
  const hit = peekRates(date)
  if (hit) return Promise.resolve(hit)
  const p = pending.get(k)
  if (p) return p
  const job = (async () => {
    let j = await fetchJson(k)
    if (!j && k !== 'latest') j = await fetchJson('latest')
    pending.delete(k)
    if (!j) return cache[k] ?? null
    const r = { ...toRates(j), fetchedAt: Date.now() }
    cache[k] = r
    if (k === 'latest' && !cache[r.date]) cache[r.date] = r
    save()
    listeners.forEach((l) => l())
    return r
  })()
  pending.set(k, job)
  return job
}

export function rateOf(r: Rates | null, c: Currency | Asset): number {
  if (c === 'TRY') return 1
  return r ? r[c] : NaN
}

/**
 * Bileşen içinde kullanılan çevirici: kur yoksa arka planda çeker ve yeniden çizer.
 * Kur hiç alınamazsa güncel (latest) kur, o da yoksa NaN döner.
 */
export function useFx() {
  const [, force] = useReducer((x: number) => x + 1, 0)
  useEffect(() => {
    listeners.add(force)
    return () => {
      listeners.delete(force)
    }
  }, [])
  const rate = (c: Currency | Asset, date: string): number => {
    if (c === 'TRY') return 1
    const r = peekRates(date)
    if (r) return r[c]
    void getRates(date)
    const fallback = peekRates(todayLocal()) ?? cache['latest'] ?? cache[date]
    if (!fallback) void getRates(todayLocal())
    return fallback ? fallback[c] : NaN
  }
  const toTRY = (amount: number, c: Currency | Asset, date: string) => (c === 'TRY' ? amount : amount * rate(c, date))
  return { rate, toTRY }
}
