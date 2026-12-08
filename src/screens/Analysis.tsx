import { ChevronLeft, ChevronRight, Eye, EyeOff, RotateCcw } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fmtMonthShort, money } from '../lib/format'
import { useFx } from '../lib/fx'
import { addMonths, buildIndexes, monthEnd, monthStart, occurrencesBetween, ymd, type Kind, type Occurrence } from '../shared/core'
import { useStore } from '../store'
import { MonthNav } from '../ui'

type Mode = 'month' | 'year'

export function Analysis() {
  const { db, today, hidden, setHidden } = useStore()
  const fx = useFx()
  const [mode, setMode] = useState<Mode>('month')
  const [month, setMonth] = useState(() => monthStart(today))
  const [year, setYear] = useState(() => Number(today.slice(0, 4)))
  const idx = useMemo(() => buildIndexes(db), [db])
  const tl = (o: Occurrence) => fx.toTRY(o.amount, o.currency, o.date)

  const from = mode === 'month' ? month : ymd(year, 1, 1)
  const to = mode === 'month' ? monthEnd(month) : ymd(year, 12, 31)
  // Kartla ödenenler kredi kartı ekstresi kaleminde zaten sayıldığı için analizde çift sayılmaz.
  const list = useMemo(() => occurrencesBetween(db, from, to, idx).filter((o) => o.status !== 'card'), [db, from, to, idx])
  const sum = (l: Occurrence[], k: Kind) => l.filter((o) => o.kind === k).reduce((a, o) => a + tl(o), 0)
  const income = sum(list, 'income')
  const expense = sum(list, 'expense')
  const expList = list.filter((o) => o.kind === 'expense')
  const paidPct = expense > 0 ? (expList.reduce((a, o) => a + fx.toTRY(o.paid, o.currency, o.date), 0) / expense) * 100 : 0

  // Grafik: aylıkta son 6 ay, yıllıkta yılın 12 ayı
  const bars = useMemo(() => {
    const months = mode === 'month' ? [5, 4, 3, 2, 1, 0].map((i) => addMonths(month, -i)) : Array.from({ length: 12 }, (_, i) => ymd(year, i + 1, 1))
    return months.map((m) => {
      const l = occurrencesBetween(db, m, monthEnd(m), idx).filter((o) => o.status !== 'card')
      return { m, inc: sum(l, 'income'), exp: sum(l, 'expense') }
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db, mode, month, year, idx, fx])
  const max = Math.max(1, ...bars.flatMap((t) => [t.inc, t.exp]))
  const monthsWithData = bars.filter((b) => b.inc || b.exp).length || 1
  const curYear = Number(today.slice(0, 4))

  return (
    <div className="screen">
      <div className="head">
        <div className="topbar">
          <h1>Analiz</h1>
          <button className="icon-btn" onClick={() => setHidden(!hidden)} aria-label="Tutarları gizle">
            {hidden ? <EyeOff /> : <Eye />}
          </button>
        </div>
        <div className="seg" style={{ marginBottom: 10 }}>
          <button className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>
            Aylık
          </button>
          <button className={mode === 'year' ? 'on' : ''} onClick={() => setMode('year')}>
            Yıllık özet
          </button>
        </div>
        {mode === 'month' ? (
          <MonthNav month={month} setMonth={setMonth} />
        ) : (
          <div className="monthnav">
            <button className="side" onClick={() => setYear(year - 1)}>
              <ChevronLeft /> {year - 1}
            </button>
            <button className="cur" onClick={() => setYear(curYear)}>
              {year !== curYear && <RotateCcw className="reset" />}
              {year}
            </button>
            <button className="side" onClick={() => setYear(year + 1)}>
              {year + 1} <ChevronRight />
            </button>
          </div>
        )}
      </div>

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

      {mode === 'year' && (
        <div className="card kpis" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div>
            <div className="lbl">Aylık ortalama gelir</div>
            <div className="val">{money(income / monthsWithData, 'TRY', { hidden })}</div>
          </div>
          <div>
            <div className="lbl">Aylık ortalama gider</div>
            <div className="val">{money(expense / monthsWithData, 'TRY', { hidden })}</div>
          </div>
        </div>
      )}

      {expense > 0 && (
        <div className="card pad">
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13.5 }}>
            <span style={{ color: 'var(--muted)' }}>{mode === 'month' ? 'Bu ayın' : 'Bu yılın'} giderlerinin ödenen kısmı</span>
            <b>%{Math.round(paidPct)}</b>
          </div>
          <div className="progress">
            <div style={{ width: `${Math.min(100, paidPct)}%` }} />
          </div>
        </div>
      )}

      <div className="card pad">
        <div style={{ fontWeight: 600, marginBottom: 12 }}>{mode === 'month' ? 'Son 6 ay' : `${year} ayları`}</div>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: mode === 'month' ? 8 : 3, height: 140 }}>
          {bars.map((t) => (
            <button
              key={t.m}
              onClick={() => {
                setMonth(t.m)
                setMode('month')
              }}
              style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', minWidth: 0 }}
            >
              <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', gap: 2, width: '100%', justifyContent: 'center' }}>
                <div style={{ width: '40%', height: `${(t.inc / max) * 100}%`, background: 'var(--green)', borderRadius: 4, minHeight: t.inc ? 3 : 0 }} />
                <div style={{ width: '40%', height: `${(t.exp / max) * 100}%`, background: 'var(--red)', borderRadius: 4, minHeight: t.exp ? 3 : 0 }} />
              </div>
              <div
                style={{
                  fontSize: mode === 'month' ? 12 : 10,
                  marginTop: 6,
                  color: mode === 'month' && t.m === month ? 'var(--text)' : 'var(--muted)',
                  fontWeight: mode === 'month' && t.m === month ? 700 : 400,
                }}
              >
                {fmtMonthShort(t.m)}
              </div>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 16, justifyContent: 'center', marginTop: 12, fontSize: 12.5, color: 'var(--muted)' }}>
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

      <Breakdown title="Giderler" kind="expense" list={list} tl={tl} />
      <Breakdown title="Gelirler" kind="income" list={list} tl={tl} />
      {mode === 'year' && <TopItems list={expList} tl={tl} />}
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

/** Yılın en çok tutan giderleri (aynı ödemenin tüm ayları toplanır). */
function TopItems({ list, tl }: { list: Occurrence[]; tl: (o: Occurrence) => number }) {
  const { db, hidden } = useStore()
  const rows = useMemo(() => {
    const map = new Map<string, { name: string; v: number; n: number; cat: string | null }>()
    for (const o of list) {
      const k = o.series.chain_id
      const cur = map.get(k) ?? { name: o.name, v: 0, n: 0, cat: o.category_id }
      cur.v += tl(o)
      cur.n++
      map.set(k, cur)
    }
    return [...map.values()].sort((a, b) => b.v - a.v).slice(0, 8)
  }, [list, tl])
  if (!rows.length) return null
  return (
    <div className="card" style={{ paddingBottom: 8 }}>
      <div className="section-head">
        <b>En çok tutan giderler</b>
      </div>
      {rows.map((r, i) => (
        <div className="bar-row" key={i}>
          <span className="dot" style={{ background: db.categories.find((c) => c.id === r.cat)?.color ?? '#6B7280' }} />
          <div className="nm">
            {r.name}
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>{r.n} kayıt</div>
          </div>
          <b>{money(r.v, 'TRY', { hidden })}</b>
        </div>
      ))}
    </div>
  )
}
