import { Check, ChevronDown, ChevronLeft, ChevronRight, CloudOff, RotateCcw } from 'lucide-react'
import { useEffect, useState, type ReactNode } from 'react'
import { addMonths, monthStart, type Category, type Kind } from './shared/core'
import { fmtMonth, fmtMonthShort } from './lib/format'
import { useStore } from './store'

export function Overlay({ onClose }: { onClose: () => void }) {
  return <div className="overlay" onClick={onClose} />
}

/** Alttan açılan sayfa. */
export function Sheet({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  useLockScroll()
  return (
    <>
      <Overlay onClose={onClose} />
      <div className="sheet">
        <div className="sheet-inner">
          <div className="grip" />
          {children}
        </div>
      </div>
    </>
  )
}

/** Tam ekran sayfa (ekleme/düzenleme formları). */
export function Page({ title, left, right, children }: { title: string; left?: ReactNode; right?: ReactNode; children: ReactNode }) {
  useLockScroll()
  return (
    <div className="page">
      <div className="page-inner">
        <div className="page-head">
          <div style={{ minWidth: 72 }}>{left}</div>
          <h2>{title}</h2>
          <div style={{ minWidth: 72, display: 'flex', justifyContent: 'flex-end' }}>{right}</div>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Dialog({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  return (
    <>
      <div className="overlay" style={{ zIndex: 55 }} onClick={onClose} />
      <div className="dialog">{children}</div>
    </>
  )
}

export function Confirm({
  title,
  text,
  ok = 'Tamam',
  danger,
  onOk,
  onClose,
}: {
  title: string
  text?: string
  ok?: string
  danger?: boolean
  onOk: () => void
  onClose: () => void
}) {
  return (
    <Dialog onClose={onClose}>
      <h3>{title}</h3>
      {text && <p>{text}</p>}
      <div className="btn-row">
        <button className="btn outline" onClick={onClose}>
          Vazgeç
        </button>
        <button
          className={'btn ' + (danger ? 'danger' : 'primary')}
          onClick={() => {
            onOk()
            onClose()
          }}
        >
          {ok}
        </button>
      </div>
    </Dialog>
  )
}

export function Radio({ on }: { on: boolean }) {
  return <span className={'radio' + (on ? ' on' : '')}>{on && <Check strokeWidth={3} />}</span>
}

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" className={'switch' + (on ? ' on' : '')} onClick={() => onChange(!on)} aria-pressed={on} />
}

export function MonthNav({ month, setMonth }: { month: string; setMonth: (m: string) => void }) {
  const { today } = useStore()
  const cur = monthStart(today)
  const prev = addMonths(month, -1)
  const next = addMonths(month, 1)
  return (
    <div className="monthnav">
      <button className="side" onClick={() => setMonth(prev)}>
        <ChevronLeft /> {fmtMonthShort(prev)}
      </button>
      <button className="cur" onClick={() => setMonth(cur)}>
        {month !== cur && <RotateCcw className="reset" />}
        {fmtMonth(month)}
      </button>
      <button className="side" onClick={() => setMonth(next)}>
        {fmtMonthShort(next)} <ChevronRight />
      </button>
    </div>
  )
}

export function Toast() {
  const { toastMsg } = useStore()
  if (!toastMsg) return null
  return <div className="toast">{toastMsg}</div>
}

export function useLockScroll() {
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [])
}

export function useCategories(kind: Kind): Category[] {
  const { db } = useStore()
  return db.categories.filter((c) => c.kind === kind).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'tr'))
}

export function catColor(cats: Category[], id: string | null): string {
  return cats.find((c) => c.id === id)?.color ?? '#6B7280'
}

export function CategoryPicker({ kind, value, onChange }: { kind: Kind; value: string | null; onChange: (id: string | null) => void }) {
  const cats = useCategories(kind)
  const [open, setOpen] = useState(false)
  const cur = cats.find((c) => c.id === value)
  return (
    <>
      <button type="button" className="cat-pick" onClick={() => setOpen(true)}>
        <span className="dot" style={{ background: cur?.color ?? '#6B7280', width: 14, height: 14 }} />
        <span className="t">{cur?.name ?? 'Kategori seç'}</span>
        <ChevronDown className="chevron" />
      </button>
      {open && (
        <Sheet onClose={() => setOpen(false)}>
          <h3 style={{ margin: '4px 4px 14px' }}>{kind === 'expense' ? 'Gider' : 'Gelir'} kategorisi</h3>
          <div className="list">
            {cats.map((c) => (
              <button
                key={c.id}
                className="item"
                onClick={() => {
                  onChange(c.id)
                  setOpen(false)
                }}
              >
                <span className="dot" style={{ background: c.color, width: 14, height: 14 }} />
                <span className="t">{c.name}</span>
                <Radio on={c.id === value} />
              </button>
            ))}
          </div>
          <p className="small-note">Kategorileri Ayarlar → Kategoriler'den düzenleyebilirsin.</p>
        </Sheet>
      )}
    </>
  )
}

/** İnternet yokken bekleyen kayıtlar için küçük uyarı. */
export function SyncNote() {
  const { pending, offline } = useStore()
  if (!offline) return null
  const why = navigator.onLine ? 'Buluta ulaşılamıyor' : 'İnternet yok'
  return (
    <div className="offline">
      <CloudOff size={15} />
      {pending > 0 ? `${why} · ${pending} değişiklik bağlanınca kaydedilecek` : why + ' · son kaydedilen hâl gösteriliyor'}
    </div>
  )
}
