import { AlertCircle, Check, ChevronDown, Clock, CreditCard, Eye, EyeOff, ListOrdered, Minus, Plus, Repeat, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { togglePaid } from '../lib/ops'
import { fmtDay, money } from '../lib/format'
import { useFx } from '../lib/fx'
import { addDays, buildIndexes, monthEnd, monthStart, occurrencesBetween, type Kind, type Occurrence } from '../shared/core'
import { useStore } from '../store'
import { catColor, MonthNav, SyncNote, useCategories } from '../ui'
import { Detail } from './Detail'
import { EntryForm } from './EntryForm'
import { RecurringList } from './RecurringList'

export function Ledger({ kind }: { kind: Kind }) {
  const { db, today, hidden, setHidden, commit } = useStore()
  const fx = useFx()
  const cats = useCategories(kind)
  const [month, setMonth] = useState(() => monthStart(today))
  const [adding, setAdding] = useState(false)
  const [listOpen, setListOpen] = useState(false)
  const [open, setOpen] = useState<{ seriesId: string; due: string } | null>(null)
  const [closed, setClosed] = useState<Record<string, boolean>>({})
  const exp = kind === 'expense'

  const idx = useMemo(() => buildIndexes(db), [db])
  const occs = useMemo(
    () => occurrencesBetween(db, month, monthEnd(month), idx).filter((o) => o.kind === kind),
    [db, month, kind, idx],
  )
  // Önceki aylardan kalan ödenmemişler (sadece içinde bulunulan ayda uyarı olarak).
  const older = useMemo(() => {
    if (month !== monthStart(today)) return []
    return occurrencesBetween(db, addDays(month, -400), addDays(month, -1), idx).filter(
      (o) => o.kind === kind && (o.status === 'unpaid' || o.status === 'partial'),
    )
  }, [db, month, kind, idx, today])

  const tl = (o: Occurrence, v: number) => fx.toTRY(v, o.currency, o.date)
  const open_ = (o: Occurrence) => o.status === 'unpaid' || o.status === 'partial'
  const sections: { key: string; title: string; cls: string; items: Occurrence[] }[] = [
    // Sıra: Geciken → Ödenen → Gelecek → Kredi kartından
    { key: 'over', title: 'Geciken', cls: 'overdue', items: occs.filter((o) => open_(o) && o.date < today) },
    { key: 'paid', title: exp ? 'Ödenen' : 'Alınan', cls: 'paid', items: occs.filter((o) => o.status === 'paid') },
    { key: 'next', title: 'Gelecek', cls: '', items: occs.filter((o) => open_(o) && o.date >= today) },
    { key: 'card', title: 'Kredi kartından', cls: '', items: occs.filter((o) => o.status === 'card') },
  ]
  const budget = occs.filter((o) => o.status !== 'card')
  const total = budget.reduce((a, o) => a + tl(o, o.amount), 0)
  const remaining = budget.reduce((a, o) => a + tl(o, o.remaining), 0)

  return (
    <div className="screen">
      <div className="head">
        <div className="topbar">
          <h1>{exp ? 'Giderler' : 'Gelirler'}</h1>
          <button className="icon-btn" onClick={() => setHidden(!hidden)} aria-label="Tutarları gizle">
            {hidden ? <EyeOff /> : <Eye />}
          </button>
          <button className="icon-btn" onClick={() => setListOpen(true)} aria-label="Düzenli kayıtlarım">
            <ListOrdered />
          </button>
          <button className="icon-btn primary" onClick={() => setAdding(true)} aria-label="Ekle">
            <Plus />
          </button>
        </div>
        <MonthNav month={month} setMonth={setMonth} />
        <SyncNote />
      </div>

      {older.length > 0 && (
        <button className="banner" onClick={() => setMonth(monthStart(older[older.length - 1].date))}>
          <AlertCircle size={20} />
          <span style={{ flex: 1 }}>
            Önceki aylardan {older.length} {exp ? 'ödenmemiş' : 'alınmamış'} kayıt var
          </span>
          <span style={{ fontSize: 13 }}>Göster ›</span>
        </button>
      )}

      {occs.length === 0 && (
        <div className="empty">
          Bu ay için {exp ? 'gider' : 'gelir'} yok.
          <br />
          Sağ üstteki <b>+</b> ile ekleyebilirsin.
        </div>
      )}

      {sections
        .filter((s) => s.items.length > 0)
        .map((s) => {
          const sum = s.items.reduce((a, o) => a + tl(o, s.key === 'paid' || s.key === 'card' ? o.amount : o.remaining), 0)
          const isClosed = closed[s.key] ?? false
          return (
            <div key={s.key} className={'card ' + s.cls}>
              <button className="section-head" style={{ width: '100%', textAlign: 'left' }} onClick={() => setClosed({ ...closed, [s.key]: !isClosed })}>
                <div>
                  <div className="lbl">
                    {s.title} · {s.items.length}
                  </div>
                  <div className="tot">{money(sum, 'TRY', { hidden })}</div>
                </div>
                <ChevronDown className={'chev' + (isClosed ? ' closed' : '')} />
              </button>
              {!isClosed &&
                s.items.map((o) => (
                  <OccRow
                    key={o.key}
                    o={o}
                    today={today}
                    color={catColor(cats, o.category_id)}
                    hidden={hidden}
                    approxTL={o.currency !== 'TRY' ? tl(o, o.amount) : null}
                    onOpen={() => setOpen({ seriesId: o.series.id, due: o.due })}
                    onToggle={() => commit(togglePaid(o, today))}
                  />
                ))}
            </div>
          )
        })}

      {occs.length > 0 && (
        <div className="totals">
          <div>
            <div className="lbl">Toplam {exp ? 'Gider' : 'Gelir'}</div>
            <div className="val">{money(total, 'TRY', { hidden })}</div>
          </div>
          <div>
            <div className="lbl">Kalan {exp ? 'Gider' : 'Gelir'}</div>
            <div className="val">{money(remaining, 'TRY', { hidden })}</div>
          </div>
        </div>
      )}

      {adding && <EntryForm kind={kind} onClose={() => setAdding(false)} />}
      {open && <Detail seriesId={open.seriesId} due={open.due} onClose={() => setOpen(null)} />}
      {listOpen && (
        <RecurringList
          kind={kind}
          onClose={() => setListOpen(false)}
          onOpen={(seriesId, due) => {
            setListOpen(false)
            setOpen({ seriesId, due })
          }}
        />
      )}
    </div>
  )
}

function OccRow({
  o,
  today,
  color,
  hidden,
  approxTL,
  onOpen,
  onToggle,
}: {
  o: Occurrence
  today: string
  color: string
  hidden: boolean
  approxTL: number | null
  onOpen: () => void
  onToggle: () => void
}) {
  const overdue = (o.status === 'unpaid' || o.status === 'partial') && o.date < today
  let cls: string = o.status
  let icon = <Minus />
  if (o.status === 'paid') icon = <Check strokeWidth={3} />
  else if (o.status === 'card') icon = <CreditCard />
  else if (o.status === 'partial') icon = <Clock />
  else if (overdue) {
    cls = 'overdue'
    icon = <X strokeWidth={3} />
  }
  const recurring = o.series.freq !== 'once'
  // Durum değişince düğme kısa bir animasyon yapar (ilk çizimde yapmaz).
  const prev = useRef(o.status)
  const [pop, setPop] = useState(false)
  useEffect(() => {
    if (prev.current !== o.status) {
      prev.current = o.status
      setPop(true)
      const t = setTimeout(() => setPop(false), 260)
      return () => clearTimeout(t)
    }
  }, [o.status])
  return (
    <div className="row" onClick={onOpen} role="button">
      <span className="dot" style={{ background: color }} />
      <button
        className={'status ' + cls + (pop ? ' pop' : '')}
        onClick={(e) => {
          e.stopPropagation()
          if (o.status === 'card') onOpen()
          else onToggle()
        }}
        aria-label={o.status === 'paid' ? 'Ödenmedi yap' : 'Ödendi yap'}
      >
        {icon}
      </button>
      <div className="main">
        <div className="name">{o.name}</div>
        <div className="sub">
          {fmtDay(o.date)}
          {recurring && (
            <>
              <Repeat size={12} />
              {o.total ? `${o.index}/${o.total}` : null}
            </>
          )}
        </div>
      </div>
      <div className="amt">
        {money(o.amount, o.currency, { hidden })}
        {o.status === 'partial' && <small>Kalan {money(o.remaining, o.currency, { hidden })}</small>}
        {o.status !== 'partial' && approxTL !== null && <small>≈ {money(approxTL, 'TRY', { hidden })}</small>}
      </div>
    </div>
  )
}
