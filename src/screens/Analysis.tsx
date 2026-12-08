import { Eye, EyeOff } from 'lucide-react'
import { useMemo, useState } from 'react'
import { money, fmtMonthShort } from '../lib/format'
import { useFx } from '../lib/fx'
import { addMonths, buildIndexes, monthEnd, monthStart, occurrencesBetween, type Kind, type Occurrence } from '../shared/core'
import { useStore } from '../store'
import { MonthNav } from '../ui'

export function Analysis() {
  const { db, today, hidden, setHidden } = useStore()
  const fx = useFx()
  const [month, setMonth] = useState(() => monthStart(today))
  const idx = useMemo(() => buildIndexes(db), [db])
  const tl = (o: Occurrence) => fx.toTRY(o.amount, o.currency, o.date)

  // Kartla ödenenler kredi kartı ekstresi kaleminde zaten sayıldığı için analizde çift sayılmaz.
  const monthOccs = useMemo(
    () => occurrencesBetween(db, month, monthEnd(month), idx).filter((o) => o.status !== 'card'),
    [db, month, idx],
  )
  const sum = (list: Occurrence[], k: Kind) => list.filter((o) => o.kind === k).reduce((a, o) => a + tl(o), 0)
  const income = sum(monthOccs, 'income')
  const expense = sum(monthOccs, 'expense')
  const expList = monthOccs.filter((o) => o.kind === 'expense')
  const paidPct = expense > 0 ? (expList.reduce((a, o) => a + fx.toTRY(o.paid, o.currency, o.date), 0) / expense) * 100 : 0

  const trend = useMemo(() => {
    const out: { m: string; inc: number; exp: number }[] = []
    for (let i = 5; i >= 0; i--) {
      const m = addMonths(month, -i)
      const list = occurrencesBetween(db, m, monthEnd(m), idx).filter((o) => o.status !== 'card')
      out.push({ m, inc: sum(list, 'income'), exp: sum(list, 'expense') })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, month, idx, fx])
  const max = Math.max(1, ...trend.flatMap((t) => [t.inc, t.exp]))

  return (
    <div className="screen">
      <div className="topbar">
        <h1>Analiz</h1>
        <button className="icon-btn" onClick={() => setHidden(!hidden)} aria-label="Tutarları gizle">
          {hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
      <MonthNav month={month} setMonth={setMonth} />

      <div className="card kpis">
        <div>
          <div className="lbl">Gelir</div>
          <div className="val">{money(income, 'TRY', { hidden })}</div>
        </div>
        <div>
          <div className="lbl">Gider</div>
          <div className="val">{money(expense, 'TRY', { hidden })}</div>
        </div>
        <div>
          <div className="lbl">Kalan</div>
          <div className={'val ' + (income - expense >= 0 ? 'pos' : 'neg')}>{money(income - expense, 'TRY', { hidden })}</div>
        </div>
      </div>

      {expense > 0 && (
        <div className="card pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 14 }}>
            <span style={{ color: 'var(--muted)' }}>Bu ayın giderlerinin ödenen kısmı</span>
            <b>%{Math.round(paidPct)}</b>
          </div>
          <div className="progress">
            <div style={{ width: `${Math.min(100, paidPct)}%` }} />
          </div>
        </div>
      )}

      <div className="card pad">
        <div style={{ fontWeight: 700, marginBottom: 12 }}>Son 6 ay</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 150 }}>
          {trend.map((t) => (
            <button key={t.m} onClick={() => setMonth(t.m)} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%' }}>
              <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', gap: 3, width: '100%', justifyContent: 'center' }}>
                <div style={{ width: '38%', height: `${(t.inc / max) * 100}%`, background: 'var(--green)', borderRadius: 5, minHeight: t.inc ? 3 : 0 }} />
                <div style={{ width: '38%', height: `${(t.exp / max) * 100}%`, background: 'var(--red)', borderRadius: 5, minHeight: t.exp ? 3 : 0 }} />
              </div>
              <div style={{ fontSize: 12, marginTop: 6, color: t.m === month ? 'var(--text)' : 'var(--muted)', fontWeight: t.m === month ? 700 : 400 }}>
                {fmtMonthShort(t.m)}
              </div>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 16, justifyContent: 'center', marginTop: 12, fontSize: 13, color: 'var(--muted)' }}>
          <span>
            <span className="dot" style={{ background: 'var(--green)', display: 'inline-block', marginRight: 6 }} />
            Gelir
          </span>
          <span>
            <span className="dot" style={{ background: 'var(--red)', display: 'inline-block', marginRight: 6 }} />
            Gider
          </span>
        </div>
      </div>

      <Breakdown title="Giderler" kind="expense" list={monthOccs} tl={tl} />
      <Breakdown title="Gelirler" kind="income" list={monthOccs} tl={tl} />
    </div>
  )
}

function Breakdown({ title, kind, list, tl }: { title: string; kind: Kind; list: Occurrence[]; tl: (o: Occurrence) => number }) {
  const { db, hidden } = useStore()
  const rows = useMemo(() => {
    const map = new Map<string, number>()
    for (const o of list.filter((o) => o.kind === kind)) map.set(o.category_id ?? '', (map.get(o.category_id ?? '') ?? 0) + tl(o))
    const total = [...map.values()].reduce((a, b) => a + b, 0)
    return [...map.entries()]
      .map(([id, v]) => {
        const c = db.categories.find((x) => x.id === id)
        return { id, name: c?.name ?? 'Kategorisiz', color: c?.color ?? '#6B7280', v, pct: total ? (v / total) * 100 : 0 }
      })
      .sort((a, b) => b.v - a.v)
  }, [list, kind, db.categories, tl])
  if (!rows.length) return null
  return (
    <div className="card" style={{ paddingBottom: 8 }}>
      <div className="section-head">
        <b>{title}</b>
      </div>
      {rows.map((r) => (
        <div className="bar-row" key={r.id}>
          <span className="pct">%{Math.round(r.pct)}</span>
          <div className="nm">
            {r.name}
            <div className="bar" style={{ width: `${Math.max(2, r.pct)}%`, background: r.color }} />
          </div>
          <b>{money(r.v, 'TRY', { hidden })}</b>
        </div>
      ))}
    </div>
  )
}
