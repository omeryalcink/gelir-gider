import { ChevronDown, CreditCard, Repeat } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fmtDate, fmtDay, freqLabel, money } from '../lib/format'
import { useFx } from '../lib/fx'
import { addDays, buildIndexes, countDue, dueDates, makeOccurrence, type Kind, type Series } from '../shared/core'
import { useStore } from '../store'
import { catColor, Page, useCategories } from '../ui'

interface Item {
  chain: string
  last: Series
  /** Bir sonraki (ya da bittiyse son) tekrar. */
  next: { seriesId: string; due: string; date: string } | null
  ended: boolean
  remaining: number | null
  total: number | null
  monthlyTRY: number
}

/** Tüm düzenli (tekrarlayan) gelir/giderlerin tek listede görünümü. */
export function RecurringList({ kind, onClose, onOpen }: { kind: Kind; onClose: () => void; onOpen: (seriesId: string, due: string) => void }) {
  const { db, today, hidden } = useStore()
  const fx = useFx()
  const cats = useCategories(kind)
  const [showEnded, setShowEnded] = useState(false)
  const exp = kind === 'expense'

  const items = useMemo(() => {
    const idx = buildIndexes(db)
    const chains = new Map<string, Series[]>()
    for (const s of db.series) {
      if (s.kind !== kind || s.freq === 'once') continue
      chains.set(s.chain_id, [...(chains.get(s.chain_id) ?? []), s])
    }
    const out: Item[] = []
    for (const [chain, list] of chains) {
      list.sort((a, b) => a.start_date.localeCompare(b.start_date))
      const last = list[list.length - 1]
      const ended = !!last.end_date && last.end_date < today
      // Sıradaki tekrar (atlananları geçerek)
      let next: Item['next'] = null
      for (const s of list) {
        for (const { due, n } of dueDates(s, today, addDays(today, 800))) {
          const o = makeOccurrence(s, due, n, idx)
          if (o) {
            next = { seriesId: s.id, due, date: o.date }
            break
          }
        }
        if (next) break
      }
      if (!next) {
        const d = dueDates(last, last.start_date, last.end_date ?? today)
        const lastDue = d[d.length - 1]
        if (lastDue) next = { seriesId: last.id, due: lastDue.due, date: lastDue.due }
      }
      const totalCounts = list.map((s) => countDue(s))
      const total = totalCounts.every((c) => c !== null) ? totalCounts.reduce((a, c) => a! + c!, 0)! : null
      const remaining = last.end_date ? dueDates(last, today, last.end_date).length : null
      const iv = Math.max(1, last.interval)
      const perMonth = last.freq === 'weekly' ? (last.amount * 52) / 12 / iv : last.freq === 'yearly' ? last.amount / 12 / iv : last.amount / iv
      out.push({ chain, last, next, ended, remaining, total, monthlyTRY: perMonth * fx.rate(last.currency, today) })
    }
    return out.sort((a, b) => (a.next?.date ?? '').localeCompare(b.next?.date ?? '') || a.last.name.localeCompare(b.last.name, 'tr'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, kind, today, fx])

  const active = items.filter((i) => !i.ended)
  const ended = items.filter((i) => i.ended)
  const budget = active.filter((i) => !i.last.card_paid).reduce((a, i) => a + i.monthlyTRY, 0)
  const card = active.filter((i) => i.last.card_paid).reduce((a, i) => a + i.monthlyTRY, 0)

  const row = (i: Item) => (
    <button key={i.chain} className="row" onClick={() => i.next && onOpen(i.next.seriesId, i.next.due)}>
      <span className="dot" style={{ background: catColor(cats, i.last.category_id) }} />
      <div className="main">
        <div className="name">{i.last.name}</div>
        <div className="sub">
          {i.last.card_paid ? <CreditCard size={12} /> : <Repeat size={12} />}
          {freqLabel(i.last.freq, i.last.interval)}
          {i.ended
            ? ` · ${fmtDate(i.last.end_date!)} bitti`
            : i.remaining !== null
              ? ` · ${i.remaining} kaldı (${fmtDate(i.last.end_date!)})`
              : i.next
                ? ` · sıradaki ${fmtDay(i.next.date)}`
                : ''}
        </div>
      </div>
      <div className="amt">
        {money(i.last.amount, i.last.currency, { hidden })}
        {i.last.currency !== 'TRY' && <small>≈ {money(i.last.amount * fx.rate(i.last.currency, today), 'TRY', { hidden })}</small>}
      </div>
    </button>
  )

  return (
    <Page
      title={exp ? 'Düzenli giderlerim' : 'Düzenli gelirlerim'}
      left={
        <button className="link-btn" onClick={onClose}>
          Kapat
        </button>
      }
    >
      <div className="card pad">
        <div style={{ color: 'var(--muted)', fontSize: 13 }}>Ayda toplam {exp ? 'düzenli gider' : 'düzenli gelir'}</div>
        <div className="big-amount" style={{ marginTop: 2 }}>
          {money(budget, 'TRY', { hidden })}
        </div>
        <div style={{ color: 'var(--muted)', fontSize: 12.5, marginTop: 2 }}>
          {active.filter((i) => !i.last.card_paid).length} kayıt
          {card > 0 && ` · ayrıca kredi kartından ${money(card, 'TRY', { hidden })}`}
          {' · '}haftalık/yıllık olanlar aylığa çevrildi
        </div>
      </div>

      {active.length === 0 && <div className="empty">Henüz tekrarlayan bir {exp ? 'gider' : 'gelir'} yok.</div>}
      {active.length > 0 && (
        <div className="card">
          <div className="section-head">
            <div>
              <div className="lbl">Devam edenler · {active.length}</div>
            </div>
          </div>
          {active.map(row)}
        </div>
      )}
      {ended.length > 0 && (
        <div className="card">
          <button className="section-head" style={{ textAlign: 'left' }} onClick={() => setShowEnded(!showEnded)}>
            <div>
              <div className="lbl">Bitenler · {ended.length}</div>
            </div>
            <ChevronDown className={'chev' + (showEnded ? '' : ' closed')} />
          </button>
          {showEnded && ended.map(row)}
        </div>
      )}
    </Page>
  )
}
