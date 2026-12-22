import { Bell, BellOff, Calendar, Check, CreditCard, EllipsisVertical, Pencil, Repeat, Tag, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { addPayment, chainEnd, deleteOccurrence, editOccurrence, removePayment, togglePaid, type Changes, type Scope } from '../lib/ops'
import { amountInput, fmtDate, fmtDay, freqLabel, money, parseAmount } from '../lib/format'
import { useFx } from '../lib/fx'
import { findOccurrence, type Occurrence } from '../shared/core'
import { useStore } from '../store'
import { catColor, Confirm, Dialog, Radio, Sheet, useCategories } from '../ui'
import { EntryForm } from './EntryForm'

export function Detail({ seriesId, due, onClose }: { seriesId: string; due: string; onClose: () => void }) {
  const { db, today, late, commit, hidden, toast } = useStore()
  const fx = useFx()
  const o = findOccurrence(db, seriesId, due)
  const cats = useCategories(o?.kind ?? 'expense')
  const [menu, setMenu] = useState(false)
  const [editing, setEditing] = useState(false)
  const [pendingEdit, setPendingEdit] = useState<Changes | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [partial, setPartial] = useState(false)
  const [pAmount, setPAmount] = useState('')
  const [pDate, setPDate] = useState(today)

  if (!o) return null
  const exp = o.kind === 'expense'
  const recurring = o.series.freq !== 'once'
  const cat = cats.find((c) => c.id === o.category_id)
  const tl = fx.toTRY(o.amount, o.currency, o.date)
  const overdue = (o.status === 'unpaid' || o.status === 'partial') && o.date < late

  const doEdit = (ch: Changes, scope: Scope) => {
    commit(editOccurrence(db, o, ch, scope))
    setPendingEdit(null)
    setEditing(false)
    // Tarih değiştiyse aynı tekrar yeni anahtarla bulunur; detayı kapatmak en güvenlisi.
    if (ch.date !== o.date || scope !== 'this') onClose()
    toast('Güncellendi')
  }

  if (editing) {
    return (
      <>
        <EntryForm
          kind={o.kind}
          occ={o}
          onClose={() => setEditing(false)}
          onEdit={(ch) => {
            if (!recurring) doEdit(ch, 'future')
            else setPendingEdit(ch)
          }}
        />
        {pendingEdit && (
          <ScopeDialog
            mode="edit"
            occ={o}
            changes={pendingEdit}
            end={chainEnd(db, o.series)}
            onClose={() => setPendingEdit(null)}
            onPick={(sc) => doEdit(pendingEdit, sc)}
          />
        )}
      </>
    )
  }

  const addPartial = () => {
    const a = parseAmount(pAmount)
    if (!(a > 0)) return toast('Tutarı yaz')
    if (a > o.remaining + 0.005) return toast(`En fazla ${money(o.remaining, o.currency)} girebilirsin`)
    commit(addPayment(o, a, pDate))
    setPartial(false)
    setPAmount('')
  }

  return (
    <Sheet onClose={onClose}>
      <div className="detail-head">
        <span className="dot" style={{ background: catColor(cats, o.category_id), width: 14, height: 14 }} />
        <h3>{o.name}</h3>
        <button className="icon-btn" onClick={() => setMenu(!menu)} aria-label="Menü">
          <EllipsisVertical />
        </button>
      </div>
      {menu && (
        <div className="menu">
          <button
            onClick={() => {
              setMenu(false)
              setEditing(true)
            }}
          >
            Düzenle <Pencil size={18} />
          </button>
          <button
            className="danger"
            onClick={() => {
              setMenu(false)
              setDeleting(true)
            }}
          >
            Sil <Trash2 size={18} />
          </button>
        </div>
      )}

      <div className="big-amount">{money(o.amount, o.currency, { hidden })}</div>
      {o.currency !== 'TRY' && <div style={{ color: 'var(--muted)' }}>≈ {money(tl, 'TRY', { hidden })}</div>}

      <div className="meta">
        <span className="chip" style={overdue ? { color: 'var(--red)' } : undefined}>
          <Calendar /> {fmtDate(o.date)}
          {overdue && ' · gecikti'}
        </span>
        {o.date !== o.due && <span className="chip">Planlanan: {fmtDay(o.due)}</span>}
        {cat && (
          <span className="chip">
            <Tag /> {cat.name}
          </span>
        )}
        <span className="chip">
          <Repeat /> {freqLabel(o.series.freq, o.series.interval)}
          {recurring && o.total ? ` · ${o.index}/${o.total}` : recurring ? ` · ${o.index}. kez` : ''}
        </span>
        {o.series.card_paid && (
          <span className="chip">
            <CreditCard /> Karttan
          </span>
        )}
        {!o.series.card_paid && (
          <span className="chip">
            {o.series.notify ? <Bell /> : <BellOff />} {o.series.notify ? 'Bildirim açık' : 'Bildirim kapalı'}
          </span>
        )}
      </div>
      {o.series.note && <p className="small-note" style={{ marginTop: -6 }}>{o.series.note}</p>}

      {o.status !== 'card' && (
        <div className="card pad" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15 }}>
            <span>
              {exp ? 'Ödenen' : 'Alınan'}: <b>{money(o.paid, o.currency, { hidden })}</b>
            </span>
            <span>
              Kalan: <b>{money(o.remaining, o.currency, { hidden })}</b>
            </span>
          </div>
          <div className="progress">
            <div style={{ width: `${Math.min(100, o.amount > 0 ? (o.paid / o.amount) * 100 : 0)}%` }} />
          </div>
          {o.payments.map((p) => (
            <div key={p.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '6px 0', fontSize: 15 }}>
              <Check size={16} color="var(--green)" />
              <span style={{ flex: 1 }}>{fmtDate(p.paid_on)}</span>
              <b>{money(p.amount, o.currency, { hidden })}</b>
              <button onClick={() => commit(removePayment(p.id))} aria-label="Ödemeyi sil" style={{ padding: 6, color: 'var(--muted)' }}>
                <X size={18} />
              </button>
            </div>
          ))}
        </div>
      )}

      {o.status !== 'card' && (
        <>
          <button className={'btn block ' + (o.status === 'paid' ? 'outline' : 'primary')} onClick={() => commit(togglePaid(o, today))}>
            {o.status === 'paid'
              ? exp
                ? 'Ödenmedi olarak işaretle'
                : 'Alınmadı olarak işaretle'
              : o.status === 'partial'
                ? `Kalanı ${exp ? 'öde' : 'al'} (${money(o.remaining, o.currency, { hidden })})`
                : exp
                  ? 'Ödendi olarak işaretle'
                  : 'Alındı olarak işaretle'}
          </button>
          {o.status !== 'paid' && !partial && (
            <button
              className="btn block outline"
              onClick={() => {
                setPartial(true)
                setPAmount('')
                setPDate(today)
              }}
            >
              + Kısmi {exp ? 'ödeme' : 'tahsilat'} ekle
            </button>
          )}
          {partial && (
            <div className="card pad" style={{ marginTop: 10 }}>
              <div className="field-row">
                <input
                  className="field"
                  autoFocus
                  inputMode="decimal"
                  placeholder={`Tutar (en fazla ${amountInput(o.remaining)})`}
                  value={pAmount}
                  onChange={(e) => setPAmount(e.target.value)}
                />
              </div>
              <input className="field" type="date" value={pDate} onChange={(e) => setPDate(e.target.value)} />
              <div className="btn-row">
                <button className="btn outline" onClick={() => setPartial(false)}>
                  Vazgeç
                </button>
                <button className="btn primary" onClick={addPartial}>
                  Ekle
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {deleting &&
        (recurring ? (
          <ScopeDialog
            mode="delete"
            occ={o}
            onClose={() => setDeleting(false)}
            onPick={(sc) => {
              commit(deleteOccurrence(db, o, sc))
              toast('Silindi')
              onClose()
            }}
          />
        ) : (
          <Confirm
            title="Silinsin mi?"
            text={`"${o.name}" ve ödeme kayıtları silinecek.`}
            ok="Sil"
            danger
            onClose={() => setDeleting(false)}
            onOk={() => {
              commit(deleteOccurrence(db, o, 'all'))
              toast('Silindi')
              onClose()
            }}
          />
        ))}
    </Sheet>
  )
}

/** "Sadece bu / Bu ve sonrakiler / Tümü" sorusu. */
export function ScopeDialog({
  mode,
  occ,
  changes,
  end,
  onPick,
  onClose,
}: {
  mode: 'edit' | 'delete'
  occ: Occurrence
  changes?: Changes
  /** Ödemenin şu anki bitiş tarihi. */
  end?: string | null
  onPick: (s: Scope) => void
  onClose: () => void
}) {
  const s = occ.series
  // Tekrar düzeni geçmiş aylara uygulanamaz: ödenmiş kayıtlar başka tarihlere kayardı.
  const repeatChanged = !!changes && (changes.freq !== s.freq || changes.interval !== s.interval)
  // Tekrar düzeni, para birimi gibi şablon ayarları tek bir kayıt için değiştirilemez.
  const seriesLevel =
    !!changes &&
    (repeatChanged ||
      changes.currency !== s.currency ||
      changes.end_date !== end ||
      changes.card_paid !== s.card_paid ||
      changes.notify !== s.notify ||
      changes.note !== s.note)
  const [scope, setScope] = useState<Scope>(seriesLevel ? 'future' : 'this')
  const opts: { key: Scope; title: string; sub: string; disabled?: boolean }[] = [
    {
      key: 'this',
      title: mode === 'edit' ? 'Sadece bu kayıt' : 'Sadece bu kayıt',
      sub: seriesLevel ? 'Tekrar/para birimi/bildirim gibi ayarlar tek kayıtta değiştirilemez' : `Sadece ${fmtDay(occ.date)} değişir`,
      disabled: seriesLevel,
    },
    {
      key: 'future',
      title: 'Bu ve sonrakiler',
      sub: mode === 'edit' ? 'Önceki aylar olduğu gibi kalır (zam gelince bunu seç)' : 'Önceki kayıtlar kalır',
    },
    {
      key: 'all',
      title: 'Tümü',
      sub: repeatChanged
        ? 'Tekrar düzeni geçmiş kayıtlarda değiştirilemez'
        : mode === 'edit'
          ? 'Geçmiş dahil bütün kayıtlar değişir'
          : 'Geçmiş dahil hepsi ve ödeme kayıtları silinir',
      disabled: repeatChanged,
    },
  ]
  return (
    <Dialog onClose={onClose}>
      <h3>{mode === 'edit' ? 'Neleri değiştireyim?' : 'Neleri sileyim?'}</h3>
      <p>"{occ.name}" tekrarlayan bir kayıt.</p>
      {opts.map((x) => (
        <button key={x.key} className="choice" disabled={x.disabled} onClick={() => setScope(x.key)}>
          <span className="t">
            {x.title}
            <small>{x.sub}</small>
          </span>
          <Radio on={scope === x.key} />
        </button>
      ))}
      <div className="btn-row">
        <button className="btn outline" onClick={onClose}>
          Vazgeç
        </button>
        <button className={'btn ' + (mode === 'delete' ? 'danger' : 'primary')} onClick={() => onPick(scope)}>
          {mode === 'delete' ? 'Sil' : 'Kaydet'}
        </button>
      </div>
    </Dialog>
  )
}
