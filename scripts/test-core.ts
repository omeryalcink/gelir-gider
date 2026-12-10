// Çekirdek mantık testleri: npx tsx scripts/test-core.ts
import assert from 'node:assert/strict'
import { overdueRemindToday, addMonths, countDue, dueDates, endForCount, lateBefore, occurrencesBetween, DEFAULT_SETTINGS, type DB } from '../src/shared/core'
import { addSeries, applyMutation, deleteOccurrence, editOccurrence, togglePaid, type Changes } from '../src/lib/ops'

;(globalThis as any).crypto ??= (await import('node:crypto')).webcrypto

let ok = 0
const t = (name: string, fn: () => void) => {
  fn()
  ok++
  console.log('✓', name)
}

t('ay sonu sabitleme', () => {
  assert.equal(addMonths('2026-01-31', 1), '2026-02-28')
  assert.equal(addMonths('2026-01-31', 2), '2026-03-31')
  assert.equal(addMonths('2026-12-15', 1), '2027-01-15')
})

t('aylık tekrar aralığı', () => {
  const s = { start_date: '2026-03-18', end_date: '2026-06-18', freq: 'monthly' as const, interval: 1 }
  assert.deepEqual(dueDates(s, '2026-01-01', '2026-12-31').map((d) => d.due), ['2026-03-18', '2026-04-18', '2026-05-18', '2026-06-18'])
  assert.equal(countDue(s), 4)
  assert.equal(endForCount(s, 4), '2026-06-18')
  assert.deepEqual(dueDates(s, '2026-05-01', '2026-05-31'), [{ due: '2026-05-18', n: 2 }])
})

t('haftalık ve yıllık', () => {
  const w = { start_date: '2026-12-01', end_date: null, freq: 'weekly' as const, interval: 2 }
  assert.deepEqual(dueDates(w, '2026-12-10', '2026-12-31').map((d) => d.due), ['2026-12-15', '2026-12-29'])
  const y = { start_date: '2024-02-29', end_date: null, freq: 'yearly' as const, interval: 1 }
  assert.deepEqual(dueDates(y, '2025-01-01', '2026-12-31').map((d) => d.due), ['2025-02-28', '2026-02-28'])
})

const base = (): DB => ({ categories: [], series: [], entries: [], payments: [], savings: [], settings: DEFAULT_SETTINGS })
const spotify = (db: DB) =>
  applyMutation(
    db,
    addSeries(
      { kind: 'expense', name: 'Spotify', amount: 50, currency: 'TRY', category_id: null, start_date: '2026-01-17', end_date: null, freq: 'monthly', interval: 1, card_paid: false, notify: true, note: null },
      false,
    ),
  )
const occ = (db: DB, month: string) => occurrencesBetween(db, month + '-01', month + '-31')
const ch = (o: ReturnType<typeof occ>[number], p: Partial<Changes>): Changes => ({
  name: o.name, amount: o.amount, currency: o.currency, category_id: o.category_id, date: o.date, freq: o.series.freq,
  interval: o.series.interval, end_date: o.series.end_date, card_paid: o.series.card_paid, notify: o.series.notify, note: o.series.note, ...p,
})

t('ödendi işaretle / geri al', () => {
  let db = spotify(base())
  const o = occ(db, '2026-03')[0]
  db = applyMutation(db, togglePaid(o, '2026-12-08'))
  const o2 = occ(db, '2026-03')[0]
  assert.equal(o2.status, 'paid')
  assert.equal(o2.payments[0].paid_on, '2026-03-17')
  db = applyMutation(db, togglePaid(o2, '2026-12-08'))
  assert.equal(occ(db, '2026-03')[0].status, 'unpaid')
})

t('sadece bu ödeme', () => {
  let db = spotify(base())
  const o = occ(db, '2026-05')[0]
  db = applyMutation(db, editOccurrence(db, o, ch(o, { amount: 99 }), 'this'))
  assert.equal(occ(db, '2026-04')[0].amount, 50)
  assert.equal(occ(db, '2026-05')[0].amount, 99)
  assert.equal(occ(db, '2026-06')[0].amount, 50)
})

t('bu ve sonrakiler (zam) — geçmiş ödenenler korunur', () => {
  let db = spotify(base())
  for (const mo of ['2026-01', '2026-02', '2026-03']) db = applyMutation(db, togglePaid(occ(db, mo)[0], '2026-12-08'))
  const o = occ(db, '2026-03')[0]
  db = applyMutation(db, editOccurrence(db, o, ch(o, { amount: 60 }), 'future'))
  assert.equal(db.series.length, 2)
  assert.equal(occ(db, '2026-02')[0].amount, 50)
  assert.equal(occ(db, '2026-02')[0].status, 'paid')
  const mar = occ(db, '2026-03')[0]
  assert.equal(mar.amount, 60)
  assert.equal(mar.status, 'paid', 'mart ödemesi yeni şablona taşınıp yeni tutara çekilmeli')
  assert.equal(occ(db, '2026-09')[0].amount, 60)
  assert.equal(occ(db, '2026-09')[0].index, 9, 'zincir içinde sıra devam etmeli')
  // Sonra tümünü 70 yap
  const sep = occ(db, '2026-09')[0]
  db = applyMutation(db, editOccurrence(db, sep, ch(sep, { amount: 70 }), 'all'))
  assert.equal(occ(db, '2026-01')[0].amount, 70)
  assert.equal(occ(db, '2026-01')[0].status, 'paid')
  assert.equal(occ(db, '2026-12')[0].amount, 70)
})

t('tümü: ödeme gününü değiştir', () => {
  let db = spotify(base())
  db = applyMutation(db, togglePaid(occ(db, '2026-02')[0], '2026-12-08'))
  const o = occ(db, '2026-06')[0]
  db = applyMutation(db, editOccurrence(db, o, ch(o, { date: '2026-06-05' }), 'all'))
  assert.equal(occ(db, '2026-02')[0].date, '2026-02-05')
  assert.equal(occ(db, '2026-02')[0].status, 'paid')
  assert.equal(occ(db, '2026-11')[0].date, '2026-11-05')
})

t('silme kapsamları', () => {
  let db = spotify(base())
  const o = occ(db, '2026-04')[0]
  let d1 = applyMutation(db, deleteOccurrence(db, o, 'this'))
  assert.equal(occ(d1, '2026-04').length, 0)
  assert.equal(occ(d1, '2026-05').length, 1)
  d1 = applyMutation(db, deleteOccurrence(db, o, 'future'))
  assert.equal(occ(d1, '2026-03').length, 1)
  assert.equal(occ(d1, '2026-04').length, 0)
  assert.equal(occ(d1, '2026-08').length, 0)
  d1 = applyMutation(db, deleteOccurrence(db, o, 'all'))
  assert.equal(d1.series.length, 0)
})

t('kısmi ödeme', () => {
  let db = spotify(base())
  const o = occ(db, '2026-12')[0]
  db = applyMutation(db, { upsert: { payments: [{ id: 'p1', series_id: o.series.id, due_date: o.due, amount: 20, paid_on: '2026-12-08' }] }, remove: {} })
  const o2 = occ(db, '2026-12')[0]
  assert.equal(o2.status, 'partial')
  assert.equal(o2.remaining, 30)
  db = applyMutation(db, togglePaid(o2, '2026-12-08'))
  assert.equal(occ(db, '2026-12')[0].status, 'paid')
})

t('bildirim saati geçince bugünküler gecikir', () => {
  const tz = 'Europe/Istanbul' // UTC+3
  assert.equal(lateBefore(tz, '15:00', new Date('2026-12-08T11:59:00Z')), '2026-12-08') // 14:59: bugünkü henüz gelecek
  assert.equal(lateBefore(tz, '15:00', new Date('2026-12-08T12:00:00Z')), '2026-12-09') // 15:00: bugünkü gecikti
  assert.equal(lateBefore(tz, '09:30', new Date('2026-12-31T21:10:00Z')), '2027-01-01') // 00:10 yeni gün, saat gelmedi
})

t('gecikenler ayardaki gün aralığıyla hatırlatılır', () => {
  const db = spotify(base())
  const o = { ...occ(db, '2026-12')[0], date: '2026-12-10' }
  const st = { ...DEFAULT_SETTINGS, overdue_expense_every: 3 }
  assert.equal(overdueRemindToday(o, '2026-12-11', st), false)
  assert.equal(overdueRemindToday(o, '2026-12-13', st), true)
  assert.equal(overdueRemindToday(o, '2026-12-16', st), true)
  assert.equal(overdueRemindToday(o, '2026-12-11', { ...st, overdue_expense_every: 1 }), true)
  assert.equal(overdueRemindToday(o, '2026-12-11', { ...st, overdue_expense_every: 0 }), false)
  assert.equal(overdueRemindToday({ ...o, kind: 'income' }, '2026-12-11', DEFAULT_SETTINGS), false)
})

console.log(`\n${ok} test geçti`)
