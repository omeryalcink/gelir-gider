import { Bell, Calendar, CreditCard, Hash, Repeat, StickyNote, Timer, Zap, CalendarClock } from 'lucide-react'
import { useState } from 'react'
import { addSeries, chainLast, shiftStart, type Changes } from '../lib/ops'
import { amountInput, CURRENCIES, parseAmount } from '../lib/format'
import { buildIndexes, countDue, endForCount, type Currency, type Freq, type Kind, type Occurrence } from '../shared/core'
import { useStore } from '../store'
import { CategoryPicker, Page, Switch, useCategories } from '../ui'

const REPEATS: { key: string; label: string; freq: Freq; interval: number }[] = [
  { key: 'once', label: 'Tek sefer', freq: 'once', interval: 1 },
  { key: 'w1', label: 'Her hafta', freq: 'weekly', interval: 1 },
  { key: 'w2', label: 'İki haftada bir', freq: 'weekly', interval: 2 },
  { key: 'm1', label: 'Her ay', freq: 'monthly', interval: 1 },
  { key: 'm2', label: 'İki ayda bir', freq: 'monthly', interval: 2 },
  { key: 'm3', label: 'Üç ayda bir', freq: 'monthly', interval: 3 },
  { key: 'm6', label: 'Altı ayda bir', freq: 'monthly', interval: 6 },
  { key: 'y1', label: 'Her yıl', freq: 'yearly', interval: 1 },
]

const repeatKey = (f: Freq, i: number) => REPEATS.find((r) => r.freq === f && r.interval === i)?.key ?? 'm1'

interface Props {
  kind: Kind
  /** Düzenleme modunda mevcut kalem. */
  occ?: Occurrence
  onClose: () => void
  /** Düzenleme kaydı (kapsam sorusunu çağıran taraf sorar). */
  onEdit?: (ch: Changes) => void
}

export function EntryForm({ kind, occ, onClose, onEdit }: Props) {
  const { db, today, commit, toast } = useStore()
  const cats = useCategories(kind)
  const editing = !!occ
  const s = occ?.series
  // Zam gibi değişikliklerde ödeme parçalara bölünür; bitiş tarihi ve taksit sayısı son parçaya göre hesaplanır.
  const last = s ? chainLast(db, s) : null

  const [mode, setMode] = useState<'now' | 'plan'>(editing ? 'plan' : 'plan')
  const [name, setName] = useState(occ?.name ?? '')
  const [amountStr, setAmountStr] = useState(amountInput(occ?.amount))
  const [currency, setCurrency] = useState<Currency>(occ?.currency ?? 'TRY')
  const [date, setDate] = useState(occ?.date ?? today)
  const [rep, setRep] = useState(s ? repeatKey(s.freq, s.interval) : 'm1')
  const [finite, setFinite] = useState(!!last?.end_date)
  const [endDate, setEndDate] = useState(last?.end_date ?? '')
  /** Taksit kutusuna yazılırken geçici metin (kutu boşaltılabilsin). */
  const [countStr, setCountStr] = useState<string | null>(null)
  const [card, setCard] = useState(s?.card_paid ?? false)
  const [notify, setNotify] = useState(s?.notify ?? true)
  const [category, setCategory] = useState<string | null>(
    occ ? occ.category_id : (cats.find((c) => c.name === 'Diğer')?.id ?? cats[0]?.id ?? null),
  )
  const [note, setNote] = useState(s?.note ?? '')

  const r = REPEATS.find((x) => x.key === rep)!
  const isOnce = mode === 'now' || r.freq === 'once'
  const repeatChanged = !!s && (r.freq !== s.freq || r.interval !== s.interval)
  /** Taksit sayısının sayılacağı başlangıç ve ondan önceki taksit adedi. */
  const baseFor = (d: string, rr = r) => {
    if (occ && s && last && !repeatChanged) {
      const from = d === occ.date ? occ.due : d
      return { start_date: shiftStart(s.freq, last.start_date, occ.due, from).start, freq: rr.freq, interval: rr.interval, before: buildIndexes(db).chainOffset.get(last.id) ?? 0 }
    }
    return { start_date: d, freq: rr.freq, interval: rr.interval, before: occ ? occ.index - 1 : 0 }
  }
  const countOf = (d: string, rr = r) => {
    if (!finite || !endDate || rr.freq === 'once') return null
    // Düzenlemede bitişe dokunulmadıysa taksit sayısı aynı kalır (gün değişse bile).
    if (occ && !repeatChanged && endDate === last?.end_date) return occ.total
    const b = baseFor(d, rr)
    return b.before + (countDue({ ...b, end_date: endDate }) ?? 0)
  }
  const count = isOnce ? null : countOf(date)
  const amount = parseAmount(amountStr)
  // Düzenlerken 0 girilebilir: her ay tutarı değişen kart ekstresi gibi kayıtlar 0 ile bekler.
  const valid = name.trim().length > 0 && (editing ? amount >= 0 : amount > 0) && !!date && (!finite || isOnce || (!!endDate && endDate >= date))

  const setCount = (n: number) => {
    const b = baseFor(date)
    if (n > b.before) setEndDate(endForCount(b, n - b.before))
  }
  /** Yeni kayıtta ilk tarih ya da tekrar değişince taksit sayısı aynı kalır, bitiş tarihi ona göre kayar. */
  const change = (d: string, key: string) => {
    const rr = REPEATS.find((x) => x.key === key)!
    const n = countOf(date)
    setDate(d)
    setRep(key)
    if (!editing && n && rr.freq !== 'once') setEndDate(endForCount({ start_date: d, freq: rr.freq, interval: rr.interval }, n))
  }

  const save = () => {
    if (!valid) return
    const end = finite && !isOnce ? endDate : null
    if (editing && onEdit) {
      onEdit({
        name: name.trim(),
        amount,
        currency,
        category_id: category,
        date,
        freq: r.freq,
        interval: r.interval,
        end_date: end,
        card_paid: kind === 'expense' ? card : false,
        notify,
        note: note.trim() || null,
      })
      return
    }
    commit(
      addSeries(
        {
          kind,
          name: name.trim(),
          amount,
          currency,
          category_id: category,
          start_date: date,
          end_date: end,
          freq: mode === 'now' ? 'once' : r.freq,
          interval: mode === 'now' ? 1 : r.interval,
          card_paid: kind === 'expense' ? card : false,
          notify: mode === 'now' ? false : notify,
          note: note.trim() || null,
        },
        mode === 'now',
      ),
    )
    toast(mode === 'now' ? 'Kaydedildi ve onaylandı' : 'Kaydedildi')
    onClose()
  }

  const word = kind === 'expense' ? 'Gider' : 'Gelir'
  return (
    <Page
      title={editing ? `${word} düzenle` : `Yeni ${word}`}
      left={
        <button className="link-btn" onClick={onClose}>
          İptal
        </button>
      }
      right={
        <button className="save-btn" disabled={!valid} onClick={save}>
          Kaydet
        </button>
      }
    >
      {!editing && (
        <>
          <div className="seg">
            <button className={mode === 'now' ? 'on' : ''} onClick={() => setMode('now')}>
              <Zap /> Anlık
            </button>
            <button className={mode === 'plan' ? 'on' : ''} onClick={() => setMode('plan')}>
              <CalendarClock /> Planlı
            </button>
          </div>
          <p className="hint">
            {mode === 'now'
              ? `Olmuş bitmiş bir ${word.toLowerCase()}. Seçtiğin tarihe ${kind === 'expense' ? 'ödendi' : 'alındı'} olarak kaydedilir.`
              : `İleri tarihli ya da her ay tekrarlayan ${word.toLowerCase()}. Günü gelince bildirim alırsın.`}
          </p>
        </>
      )}

      <div className="group-title">{word} bilgileri</div>
      <input
        className="field"
        placeholder={kind === 'expense' ? 'Ad (ör. Spotify, Turkcell Fatura)' : 'Ad (ör. Maaş, Proje ödemesi)'}
        value={name}
        onChange={(e) => setName(e.target.value)}
        style={{ marginBottom: 10 }}
        autoCapitalize="words"
      />
      <div className="field-row">
        <input className="field" placeholder="Tutar" inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} />
        <select className="cur-select" value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
          {CURRENCIES.map((c) => (
            <option key={c.code} value={c.code}>
              {c.flag} {c.code}
            </option>
          ))}
        </select>
      </div>

      <div className="group-title">Tarih{mode === 'plan' ? ' ve tekrar' : ''}</div>
      <div className="list">
        {mode === 'plan' && (
          <label className="item">
            <span className="ic">
              <Repeat />
            </span>
            <span className="t">Tekrar</span>
            <select value={rep} onChange={(e) => change(date, e.target.value)}>
              {REPEATS.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="item">
          <span className="ic">
            <Calendar />
          </span>
          <span className="t">
            {editing ? 'Bu kaydın tarihi' : mode === 'now' || isOnce ? 'Tarih' : 'İlk tarih'}
            {!editing && !isOnce && <small>Sonraki tekrarlar bu günden itibaren hesaplanır</small>}
          </span>
          <input type="date" value={date} onChange={(e) => e.target.value && change(e.target.value, rep)} />
        </label>
        {!isOnce && (
          <div className="item">
            <span className="ic">
              <Timer />
            </span>
            <span className="t">
              Sonlu ödeme<small>Taksit gibi belli bir tarihte biter</small>
            </span>
            <Switch
              on={finite}
              onChange={(v) => {
                setFinite(v)
                const b = baseFor(date)
                if (v && !endDate) setEndDate(endForCount(b, Math.max(1, 12 - b.before)))
              }}
            />
          </div>
        )}
        {!isOnce && finite && (
          <>
            <label className="item">
              <span className="ic">
                <Calendar />
              </span>
              <span className="t">Bitiş tarihi</span>
              <input type="date" value={endDate} min={date} onChange={(e) => setEndDate(e.target.value)} />
            </label>
            <div className="item">
              <span className="ic">
                <Hash />
              </span>
              <span className="t">
                Taksit sayısı<small>Bitiş tarihiyle birlikte değişir</small>
              </span>
              <input
                className="mini"
                inputMode="numeric"
                value={countStr ?? count ?? ''}
                onChange={(e) => {
                  const t = e.target.value.replace(/\D/g, '').slice(0, 3)
                  setCountStr(t)
                  setCount(parseInt(t || '0', 10))
                }}
                onBlur={() => setCountStr(null)}
              />
            </div>
          </>
        )}
      </div>

      <div className="group-title">Seçenekler</div>
      <div className="list">
        {kind === 'expense' && (
          <div className="item">
            <span className="ic">
              <CreditCard />
            </span>
            <span className="t">
              Kredi kartından çekiliyor
              <small>Kart ekstresinde zaten göründüğü için toplamlara eklenmez, bildirim gelmez</small>
            </span>
            <Switch on={card} onChange={setCard} />
          </div>
        )}
        {mode === 'plan' && !card && (
          <div className="item">
            <span className="ic">
              <Bell />
            </span>
            <span className="t">
              Bildirim
              <small>Günü gelince {kind === 'expense' ? 'ödenene' : 'alınana'} kadar hatırlat</small>
            </span>
            <Switch on={notify} onChange={setNotify} />
          </div>
        )}
      </div>

      <div className="group-title">Kategori</div>
      <CategoryPicker kind={kind} value={category} onChange={setCategory} />

      <div className="group-title">
        <StickyNote size={13} style={{ verticalAlign: -2 }} /> Not (isteğe bağlı)
      </div>
      <textarea className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ör. hangi karttan, hesap no…" />
    </Page>
  )
}
