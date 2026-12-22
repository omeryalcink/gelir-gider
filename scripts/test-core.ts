// Çekirdek mantık testleri: npx tsx scripts/test-core.ts
import assert from 'node:assert/strict'
import { overdueRemindToday, addMonths, countDue, dueDates, endForCount, lateBefore, occurrencesBetween, DEFAULT_SETTINGS, type DB } from '../src/shared/core'
import { addSeries, applyMutation, chainEnd, deleteOccurrence, editOccurrence, restoreMutations, togglePaid, type Changes, type Scope, type SeriesInput } from '../src/lib/ops'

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

// ---------- Düzenlemede kayıt bozulmaması ----------

const make = (p: Partial<SeriesInput>) =>
  applyMutation(
    base(),
    addSeries(
      { kind: 'expense', name: 'X', amount: 50, currency: 'TRY', category_id: null, start_date: '2026-01-17', end_date: null, freq: 'monthly', interval: 1, card_paid: false, notify: true, note: null, ...p },
      false,
    ),
  )
/** Formun yaptığı gibi düzenler: bitiş tarihi olarak ödemenin asıl bitişini gönderir. */
const edit = (db: DB, month: string, p: Partial<Changes>, scope: Scope) => {
  const o = occ(db, month)[0]
  return applyMutation(db, editOccurrence(db, o, ch(o, { end_date: chainEnd(db, o.series), ...p }), scope))
}
const pay = (db: DB, month: string) => applyMutation(db, togglePaid(occ(db, month)[0], '2027-12-31'))
const rows = (db: DB, to = '2026-12-31') => occurrencesBetween(db, '2026-01-01', to).map((o) => `${o.date.slice(5)}:${o.amount}:${o.status}`)

t('kart ekstresi: başka ayar değişince aylık tutarlar yayılmaz', () => {
  let db = make({ amount: 0 })
  for (const [m, a] of [['2026-01', 1000], ['2026-02', 2000], ['2026-03', 3000]] as const) db = pay(edit(db, m, { amount: a }, 'this'), m)
  db = edit(db, '2026-05', { amount: 5000 }, 'this')
  const before = rows(db)
  for (const scope of ['future', 'all'] as const) {
    const next = edit(db, '2026-03', { notify: false }, scope)
    assert.deepEqual(rows(next), before)
    assert.equal(occ(next, '2026-08')[0].series.notify, false)
  }
  assert.deepEqual(rows(edit(db, '2026-04', { name: 'Enpara' }, 'future')), before)
})

t('önce "sadece bu", sonra değiştirmeden "bu ve sonrakiler": tutar yayılır', () => {
  const db = edit(edit(make({}), '2026-05', { amount: 60 }, 'this'), '2026-05', {}, 'future')
  assert.deepEqual([occ(db, '2026-04')[0].amount, occ(db, '2026-05')[0].amount, occ(db, '2026-06')[0].amount], [50, 60, 60])
})

t('zamdan önceki aydan "tümü": sonraki aylar kaybolmaz', () => {
  const db = edit(make({}), '2026-03', { amount: 60 }, 'future')
  const next = edit(db, '2026-01', { name: 'Yeni ad' }, 'all')
  assert.deepEqual(rows(next), rows(db))
  assert.equal(occ(next, '2026-11')[0].name, 'Yeni ad')
})

t('ayın 31: Şubatta zam yapınca gün 28 olarak kalmaz', () => {
  let db = edit(make({ start_date: '2026-01-31' }), '2026-02', { amount: 60 }, 'future')
  assert.deepEqual(occurrencesBetween(db, '2026-01-01', '2026-05-31').map((o) => o.date), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31'])
  assert.deepEqual(occurrencesBetween(db, '2026-01-01', '2026-05-31').map((o) => o.index), [1, 2, 3, 4, 5])
  db = edit(make({}), '2026-03', { date: '2026-03-31' }, 'all')
  assert.deepEqual(occurrencesBetween(db, '2026-01-01', '2026-04-30').map((o) => o.date), ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30'])
})

t('zamlı ödemede gün öne alınınca ay iki kez çıkmaz', () => {
  const db = edit(edit(make({}), '2026-03', { amount: 60 }, 'future'), '2026-06', { date: '2026-06-05' }, 'all')
  for (let m = 1; m <= 12; m++) assert.equal(occ(db, `2026-${String(m).padStart(2, '0')}`).length, 1)
  assert.equal(occ(db, '2026-02')[0].amount, 50)
  assert.equal(occ(db, '2026-03')[0].amount, 60)
})

t('taksitte gün değişince taksit ve ödeme kaybolmaz', () => {
  let db = make({ end_date: '2026-06-17' })
  for (let m = 1; m <= 6; m++) db = pay(db, `2026-0${m}`)
  const next = edit(db, '2026-02', { date: '2026-02-20' }, 'all')
  assert.deepEqual(rows(next), ['01-20:50:paid', '02-20:50:paid', '03-20:50:paid', '04-20:50:paid', '05-20:50:paid', '06-20:50:paid'])
  assert.equal(next.payments.length, 6)
  assert.equal(rows(edit(db, '2026-02', { date: '2026-02-20' }, 'future')).length, 6)
})

t('yıllık ödemede ay değişir; ay sonundan sonraki aya geçiş', () => {
  const y = edit(make({ freq: 'yearly', start_date: '2026-03-15' }), '2026-03', { date: '2026-04-10' }, 'all')
  assert.deepEqual(occurrencesBetween(y, '2026-01-01', '2027-12-31').map((o) => o.date), ['2026-04-10', '2027-04-10'])
  const m = edit(make({ start_date: '2026-01-30' }), '2026-06', { date: '2026-07-01' }, 'all')
  assert.deepEqual(rows(m).slice(0, 2), ['02-01:50:unpaid', '03-01:50:unpaid'])
})

t('bitiş tarihi: kısaltınca sonrası gider, uzatınca eklenir', () => {
  const db = edit(make({ end_date: '2026-10-17' }), '2026-04', { amount: 60 }, 'future')
  assert.equal(rows(db).length, 10)
  assert.equal(rows(edit(db, '2026-02', { end_date: '2026-12-17' }, 'future')).length, 12)
  assert.deepEqual(rows(edit(db, '2026-02', { end_date: '2026-03-17' }, 'future')), ['01-17:50:unpaid', '02-17:50:unpaid', '03-17:50:unpaid'])
})

t('tekrar düzeni değişince geçmiş ödemeler yerinde kalır', () => {
  let db = make({})
  for (const m of ['2026-01', '2026-02', '2026-03']) db = pay(db, m)
  for (const scope of ['future', 'all'] as const) {
    const next = edit(db, '2026-03', { freq: 'monthly', interval: 3 }, scope)
    assert.deepEqual(rows(next), ['01-17:50:paid', '02-17:50:paid', '03-17:50:paid', '06-17:50:unpaid', '09-17:50:unpaid', '12-17:50:unpaid'])
  }
  const once = pay(make({ freq: 'once' }), '2026-01')
  assert.deepEqual(rows(edit(once, '2026-01', { freq: 'monthly' }, 'future'), '2026-02-28'), ['01-17:50:paid', '02-17:50:unpaid'])
})

t('rastgele düzenlemeler: dokunulmayan hiçbir şey değişmez', () => {
  let seed = 7
  const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  const view = (db: DB) => occurrencesBetween(db, '2025-01-01', '2029-12-31')
  const sig = (db: DB) => view(db).map((o) => `${o.date}|${o.amount}|${o.status}|${o.index}/${o.total}`)
  for (let run = 0; run < 400; run++) {
    const freq = (['monthly', 'monthly', 'weekly', 'yearly'] as const)[rnd(4)]
    const start = `2026-0${1 + rnd(3)}-${String(1 + rnd(28)).padStart(2, '0')}`
    let db = make({ freq, interval: 1 + rnd(2), start_date: rnd(3) ? start : '2026-01-31' })
    if (rnd(2)) db = edit(db, view(db)[0].date.slice(0, 7), { end_date: view(db)[Math.min(view(db).length - 1, 2 + rnd(9))].due }, 'all')
    for (let step = 0; step < 8; step++) {
      const list = view(db)
      const o = list[rnd(Math.min(list.length, 12))]
      const go = (p: Partial<Changes>, scope: Scope) => applyMutation(db, editOccurrence(db, o, ch(o, { end_date: chainEnd(db, o.series), ...p }), scope))
      const scope: Scope = rnd(2) ? 'future' : 'all'
      const before = sig(db)
      const at = list.indexOf(o)
      const kind = rnd(5)
      if (kind === 0) db = applyMutation(db, togglePaid(o, '2029-12-31'))
      else if (kind === 1) db = go({ amount: 100 + rnd(900) }, 'this')
      else if (kind === 2) {
        db = go({ name: 'ad' + step }, scope)
        assert.deepEqual(sig(db), before, 'ad değişince başka hiçbir şey değişmemeli')
        view(db).forEach((x, i) => (scope === 'all' || i >= at) && assert.equal(x.name, 'ad' + step))
      } else if (kind === 3) {
        const a = 100 + rnd(900)
        db = go({ amount: a }, scope)
        const after = view(db)
        assert.deepEqual(after.map((x) => `${x.date}|${x.index}`), list.map((x) => `${x.date}|${x.index}`))
        after.forEach((x, i) => assert.equal(x.amount, scope === 'all' || i >= at ? a : list[i].amount))
        after.forEach((x, i) => list[i].status !== 'partial' && assert.equal(x.status, list[i].status))
      } else if (freq !== 'weekly') {
        const day = 1 + rnd(28)
        if (day === Number(o.date.slice(8))) continue
        const paid = db.payments.length
        db = go({ date: o.date.slice(0, 8) + String(day).padStart(2, '0') }, 'all')
        assert.equal(db.payments.length, paid, 'gün değişince ödeme kaybolmamalı')
        assert.deepEqual(view(db).map((x) => `${x.amount}|${x.status}|${x.index}/${x.total}`), list.map((x) => `${x.amount}|${x.status}|${x.index}/${x.total}`))
      }
      const keys = new Set(view(db).map((x) => x.key))
      for (const p of db.payments) assert.ok(keys.has(p.series_id + '|' + p.due_date), 'sahipsiz ödeme')
    }
  }
})

t('yedek: önce yazılır sonra silinir, sonuç yedeğin aynısı', () => {
  const backup = pay(edit(make({}), '2026-02', { amount: 80 }, 'this'), '2026-02')
  const extra = spotify(edit(backup, '2026-02', { amount: 90 }, 'this'))
  const cur: DB = { ...extra, entries: extra.entries.map((e) => ({ ...e, id: 'baska-' + e.id })) }
  const { add, clean } = restoreMutations(cur, backup)
  assert.deepEqual(add.remove, {})
  const mid = applyMutation(cur, add)
  assert.ok(rows(backup).every((r) => rows(mid).includes(r)), 'yarıda kalırsa yedekteki her şey yerinde')
  const done = applyMutation(mid, clean)
  assert.deepEqual(rows(done), rows(backup))
  assert.equal(done.series.length, 1)
  assert.equal(done.entries.length, 1)
})

console.log(`\n${ok} test geçti`)
