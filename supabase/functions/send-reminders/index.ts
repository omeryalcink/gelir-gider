// Hatırlatma gönderici. Veritabanındaki zamanlayıcı (pg_cron) bunu 5 dakikada bir çağırır.
// Her kullanıcı için: bildirim saati geldiyse ödenmemiş kalemleri telefonuna bildirir.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'
import { addDays, DEFAULT_SETTINGS, overdueRemindToday, pendingReminders, todayIn, type DB, type Occurrence, type Settings } from '../_shared/core.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? ''
const VAPID_PUBLIC = Deno.env.get('VAPID_PUBLIC_KEY')!
const VAPID_PRIVATE = Deno.env.get('VAPID_PRIVATE_KEY')!
const VAPID_SUBJECT = Deno.env.get('VAPID_SUBJECT') ?? 'mailto:bildirim@example.com'

webpush.setVapidDetails(VAPID_SUBJECT, VAPID_PUBLIC, VAPID_PRIVATE)
const sb = createClient(SUPABASE_URL, SERVICE_KEY, { auth: { persistSession: false } })

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
const toHHMM = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`

function nowMinutes(tz: string, now: Date): number {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now)
  const h = Number(p.find((x) => x.type === 'hour')!.value)
  const m = Number(p.find((x) => x.type === 'minute')!.value)
  return h * 60 + m
}

/** Bugünün bildirim saatleri: ilk saat + (tekrar açıksa) her N saatte bir, en geç saate kadar. */
function slots(s: Settings): number[] {
  const first = toMin(s.notify_time)
  const out = [first]
  if (s.repeat_enabled && s.repeat_hours > 0) {
    const last = toMin(s.repeat_until)
    for (let t = first + s.repeat_hours * 60; t <= last; t += s.repeat_hours * 60) out.push(t)
  }
  return out
}

function whenText(o: Occurrence, today: string): string {
  if (o.date === today) return 'Bugün'
  if (o.date === addDays(today, 1)) return 'Yarın'
  if (o.date > today) return `${Math.round((Date.parse(o.date) - Date.parse(today)) / 86400000)} gün sonra`
  const late = Math.round((Date.parse(today) - Date.parse(o.date)) / 86400000)
  return `${late} gün gecikti`
}

/** Her kalem kendi bildirimiyle gelir. Tutar yazılmaz. */
function buildMessage(o: Occurrence, today: string, followUp: boolean) {
  const exp = o.kind === 'expense'
  const overdue = o.date < today
  const title = overdue
    ? `${exp ? 'Ödenmedi' : 'Gelmedi'}: ${o.name}`
    : `${followUp ? 'Hatırlatma: ' : ''}${o.name} ${exp ? 'ödeme' : 'gelir'} günü`
  return { title, body: whenText(o, today) }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function loadUserDb(userId: string): Promise<DB> {
  const q = async (t: string) => {
    const out: Record<string, unknown>[] = []
    for (let from = 0; ; from += 1000) {
      const { data, error } = await sb.from(t).select('*').eq('user_id', userId).range(from, from + 999)
      if (error) throw error
      out.push(...(data ?? []))
      if (!data || data.length < 1000) break
    }
    return out.map((r) => {
      for (const k of ['amount', 'interval', 'rate']) if (r[k] !== null && r[k] !== undefined) r[k] = Number(r[k])
      for (const k of ['start_date', 'end_date', 'due_date', 'date', 'paid_on']) if (typeof r[k] === 'string') r[k] = (r[k] as string).slice(0, 10)
      return r
    })
  }
  const [series, entries, payments, st] = await Promise.all([
    q('series'),
    q('entries'),
    q('payments'),
    sb.from('settings').select('data').eq('user_id', userId).maybeSingle(),
  ])
  return {
    categories: [],
    savings: [],
    series: series as unknown as DB['series'],
    entries: entries as unknown as DB['entries'],
    payments: payments as unknown as DB['payments'],
    settings: { ...DEFAULT_SETTINGS, ...((st.data?.data as Partial<Settings>) ?? {}) },
  }
}

async function run(force: boolean): Promise<Record<string, unknown>[]> {
  const now = new Date()
  const { data: subs, error } = await sb.from('push_subscriptions').select('*')
  if (error) throw error
  const byUser = new Map<string, typeof subs>()
  for (const s of subs ?? []) byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s])

  const report: Record<string, unknown>[] = []
  for (const [userId, list] of byUser) {
    try {
      const db = await loadUserDb(userId)
      const s = db.settings
      if (!s.notify_enabled && !force) continue
      const today = todayIn(s.timezone, now)
      const nowM = nowMinutes(s.timezone, now)
      const all = slots(s)
      // Geçmiş en son bildirim saati (90 dk içinde kaçırılmışsa yine gönder).
      const slot = [...all].reverse().find((t) => t <= nowM)
      if (slot === undefined && !force) continue
      if (!force && nowM - slot! > 90) continue
      const key = `${today}|${toHHMM(slot ?? nowM)}`
      if (!force) {
        const { error: dup } = await sb.from('notification_log').insert({ user_id: userId, slot: key })
        if (dup) continue // bu saat için zaten gönderildi
      }
      const { due, overdue } = pendingReminders(db, today)
      const isFirst = slot === all[0]
      // Gecikenler yalnızca ilk saatte ve ayardaki gün aralığıyla; bugünküler her tekrarda.
      const items = [...(isFirst ? overdue.filter((o) => overdueRemindToday(o, today, s)) : []), ...due]
      if (!items.length) {
        report.push({ userId, key, sent: 0 })
        continue
      }
      let sent = 0
      const gone = new Set<string>()
      const log: string[] = []
      for (const [i, o] of items.entries()) {
        // Art arda gelen bildirimleri iPhone bazen düşürüyor; aralarına biraz zaman koy.
        if (i > 0) await sleep(2500)
        // Aynı kalemin yeni hatırlatması eskisinin yerine geçer (etiket kaleme özel).
        const payload = JSON.stringify({ ...buildMessage(o, today, !isFirst), tag: `gg-${o.key}` })
        for (const sub of list!) {
          if (gone.has(sub.id)) continue
          try {
            const r = await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, payload, {
              TTL: 6 * 3600,
              urgency: 'high',
            })
            sent++
            log.push(`${o.name} → ${r.statusCode}`)
          } catch (e) {
            const code = (e as { statusCode?: number }).statusCode
            log.push(`${o.name} → hata ${code ?? String(e)}`)
            if (code === 404 || code === 410) {
              gone.add(sub.id)
              await sb.from('push_subscriptions').delete().eq('id', sub.id)
            } else console.error('push hata', code, e)
          }
        }
      }
      if (!force) await sb.from('notification_log').update({ details: log }).eq('user_id', userId).eq('slot', key)
      report.push({ userId, key, items: items.length, sent, log })
    } catch (e) {
      console.error('kullanıcı hata', userId, e)
      report.push({ userId, error: String(e) })
    }
  }
  // Eski kayıtları temizle
  await sb.from('notification_log').delete().lt('sent_at', new Date(Date.now() - 7 * 86400000).toISOString())
  return report
}

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined

Deno.serve(async (req) => {
  if (CRON_SECRET && req.headers.get('x-cron-secret') !== CRON_SECRET) return new Response('yetkisiz', { status: 401 })
  const url = new URL(req.url)
  const force = url.searchParams.get('test') === '1'
  // Zamanlayıcı 30 sn bekler; bildirimler aralıklı gittiği için iş arka planda sürer.
  if (!force && typeof EdgeRuntime !== 'undefined') {
    EdgeRuntime.waitUntil(run(false).catch((e) => console.error('çalıştırma hata', e)))
    return new Response(JSON.stringify({ ok: true, started: true }), { headers: { 'Content-Type': 'application/json' } })
  }
  try {
    const report = await run(force)
    return new Response(JSON.stringify({ ok: true, report }), { headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    return new Response(String(e), { status: 500 })
  }
})
