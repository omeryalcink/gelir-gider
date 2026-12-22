import { ArrowDownLeft, ArrowUpRight, Eye, EyeOff, Plus, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { removeRow, uid, upsertRow } from '../lib/ops'
import { amountInput, ASSETS, assetAmount, fmtDate, money, num, parseAmount } from '../lib/format'
import { getRates, isRateFor, rateOf, useFx } from '../lib/fx'
import type { Asset, Saving } from '../shared/core'
import { useStore } from '../store'
import { Confirm, Page } from '../ui'

export function Savings() {
  const { db, today, hidden, setHidden } = useStore()
  const fx = useFx()
  const [form, setForm] = useState<Saving | 'new' | null>(null)

  const list = useMemo(() => [...db.savings].sort((a, b) => b.date.localeCompare(a.date)), [db.savings])
  const byAsset = ASSETS.map((a) => {
    const rows = db.savings.filter((s) => s.asset === a.code)
    const qty = rows.reduce((x, s) => x + s.amount, 0)
    const cost = rows.reduce((x, s) => x + s.amount * s.rate, 0)
    const nowRate = fx.rate(a.code, today)
    return { ...a, qty, cost, now: qty * nowRate, nowRate, count: rows.length }
  }).filter((a) => a.count > 0)
  const totalNow = byAsset.reduce((x, a) => x + a.now, 0)
  const totalCost = byAsset.reduce((x, a) => x + a.cost, 0)
  const gain = totalNow - totalCost

  return (
    <div className="screen">
      <div className="head">
      <div className="topbar">
        <h1>Birikim</h1>
        <button className="icon-btn" onClick={() => setHidden(!hidden)} aria-label="Tutarları gizle">
          {hidden ? <EyeOff /> : <Eye />}
        </button>
        <button className="icon-btn primary" onClick={() => setForm('new')} aria-label="Ekle">
          <Plus />
        </button>
      </div>
      </div>

      {byAsset.length === 0 ? (
        <div className="empty">
          Biriktirdiğin altın, döviz ve TL'yi buraya yaz.
          <br />
          Alış günündeki değeriyle bugünkü değerini yan yana görürsün.
          <br />
          <br />
          <button className="btn primary" style={{ padding: '0 22px', flex: 'none' }} onClick={() => setForm('new')}>
            İlk birikimi ekle
          </button>
        </div>
      ) : (
        <>
          <div className="card pad">
            <div style={{ color: 'var(--muted)', fontSize: 14 }}>Bugünkü toplam değer</div>
            <div className="big-amount" style={{ margin: '4px 0' }}>
              {money(totalNow, 'TRY', { hidden })}
            </div>
            <div style={{ fontSize: 14, color: 'var(--muted)' }}>
              Alındığı günlerin kuruyla: {money(totalCost, 'TRY', { hidden })} ·{' '}
              <span className={gain >= 0 ? 'pos' : 'neg'}>
                {gain >= 0 ? '+' : ''}
                {money(gain, 'TRY', { hidden })}
                {totalCost > 0 && !hidden ? ` (%${num((gain / totalCost) * 100)})` : ''}
              </span>
            </div>
          </div>

          <div className="asset-grid">
            {byAsset.map((a) => {
              const g = a.now - a.cost
              return (
                <div className="asset" key={a.code}>
                  <div className="lbl">{a.label}</div>
                  <div className="qty">{assetAmount(a.qty, a.code, hidden)}</div>
                  {a.code !== 'TRY' && (
                    <>
                      <div className="now">{money(a.now, 'TRY', { hidden })}</div>
                      <div className={'now ' + (g >= 0 ? 'pos' : 'neg')} style={{ fontSize: 13 }}>
                        {g >= 0 ? '+' : ''}
                        {money(g, 'TRY', { hidden })}
                      </div>
                      <div className="rate">
                        Bugün 1 {a.code === 'XAU' ? 'gr' : a.unit} = {money(a.nowRate, 'TRY', { decimals: true })}
                      </div>
                    </>
                  )}
                </div>
              )
            })}
          </div>

          <div className="card">
            <div className="section-head">
              <div className="lbl">Hareketler · {list.length}</div>
            </div>
            {list.map((s) => {
              const a = ASSETS.find((x) => x.code === s.asset)!
              const then = s.amount * s.rate
              const now = s.amount * fx.rate(s.asset, today)
              return (
                <button className="row" key={s.id} onClick={() => setForm(s)}>
                  <span className={'status ' + (s.amount >= 0 ? 'paid' : 'overdue')} style={{ width: 40, height: 40, borderRadius: 12 }}>
                    {s.amount >= 0 ? <ArrowDownLeft /> : <ArrowUpRight />}
                  </span>
                  <div className="main">
                    <div className="name">
                      {assetAmount(Math.abs(s.amount), s.asset, hidden)} {s.asset === 'XAU' ? 'altın' : a.code === 'TRY' ? '' : a.label.toLowerCase()}
                    </div>
                    <div className="sub">
                      {fmtDate(s.date)}
                      {s.note ? ` · ${s.note}` : ''}
                    </div>
                  </div>
                  {s.asset !== 'TRY' && (
                    <div className="amt">
                      {money(now, 'TRY', { hidden })}
                      <small>o gün {money(then, 'TRY', { hidden })}</small>
                    </div>
                  )}
                </button>
              )
            })}
          </div>
          <p className="small-note">
            Kurlar günlük piyasa verisinden otomatik gelir (altın: 24 ayar gram, ons fiyatından). Kuyumcu fiyatı biraz farklıysa kaydı açıp kuru elle
            düzeltebilirsin.
          </p>
        </>
      )}

      {form && <SavingForm initial={form === 'new' ? null : form} onClose={() => setForm(null)} />}
    </div>
  )
}

function SavingForm({ initial, onClose }: { initial: Saving | null; onClose: () => void }) {
  const { today, commit, toast } = useStore()
  const [asset, setAsset] = useState<Asset>(initial?.asset ?? 'XAU')
  const [dir, setDir] = useState<'in' | 'out'>(initial && initial.amount < 0 ? 'out' : 'in')
  const [amountStr, setAmountStr] = useState(amountInput(initial ? Math.abs(initial.amount) : null))
  const [date, setDate] = useState(initial?.date ?? today)
  const [rateStr, setRateStr] = useState(amountInput(initial?.rate))
  const [rateTouched, setRateTouched] = useState(!!initial)
  const [note, setNote] = useState(initial?.note ?? '')
  const [loadingRate, setLoadingRate] = useState(false)
  const [noRate, setNoRate] = useState(false)
  const [confirmDel, setConfirmDel] = useState(false)

  // Tarih ya da varlık değişince o günün kurunu getir (elle girilmediyse).
  useEffect(() => {
    if (asset === 'TRY') {
      setRateStr('1')
      return
    }
    if (rateTouched) return
    let alive = true
    setLoadingRate(true)
    setNoRate(false)
    getRates(date).then((r) => {
      if (!alive) return
      setLoadingRate(false)
      const v = isRateFor(r, date) ? rateOf(r, asset) : NaN
      // O günün kuru yoksa bugünkünü o günmüş gibi yazma; kullanıcı elle girsin.
      setNoRate(!isFinite(v))
      if (!isFinite(v)) setRateStr('')
      else setRateStr(amountInput(Math.round(v * 100) / 100))
    })
    return () => {
      alive = false
    }
  }, [asset, date, rateTouched])

  const amount = parseAmount(amountStr)
  const rate = asset === 'TRY' ? 1 : parseAmount(rateStr)
  const valid = amount > 0 && rate > 0 && !!date
  const a = ASSETS.find((x) => x.code === asset)!

  const save = () => {
    if (!valid) return
    commit(
      upsertRow('savings', {
        id: initial?.id ?? uid(),
        asset,
        amount: dir === 'in' ? amount : -amount,
        date,
        rate,
        note: note.trim() || null,
      }),
    )
    toast('Kaydedildi')
    onClose()
  }

  return (
    <Page
      title={initial ? 'Birikimi düzenle' : 'Yeni birikim'}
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
      <div className="seg">
        <button className={dir === 'in' ? 'on' : ''} onClick={() => setDir('in')}>
          <ArrowDownLeft /> Ekledim
        </button>
        <button className={dir === 'out' ? 'on' : ''} onClick={() => setDir('out')}>
          <ArrowUpRight /> Bozdurdum
        </button>
      </div>

      <div className="group-title">Ne biriktirdin?</div>
      <div className="seg" style={{ marginBottom: 10 }}>
        {ASSETS.map((x) => (
          <button
            key={x.code}
            className={asset === x.code ? 'on' : ''}
            onClick={() => {
              setAsset(x.code)
              setRateTouched(false)
            }}
          >
            {x.code === 'XAU' ? 'Altın' : x.code === 'TRY' ? 'TL' : x.code}
          </button>
        ))}
      </div>
      <div className="field-row">
        <input
          className="field"
          inputMode="decimal"
          placeholder={asset === 'XAU' ? 'Kaç gram?' : 'Miktar'}
          value={amountStr}
          onChange={(e) => setAmountStr(e.target.value)}
        />
        <div className="cur-select" style={{ display: 'grid', placeItems: 'center', width: 70 }}>
          {a.unit}
        </div>
      </div>

      <div className="group-title">Tarih ve kur</div>
      <div className="list">
        <label className="item">
          <span className="t">Tarih</span>
          <input
            type="date"
            value={date}
            max={today}
            onChange={(e) => {
              if (!e.target.value) return
              setDate(e.target.value)
              setRateTouched(false)
            }}
          />
        </label>
        {asset !== 'TRY' && (
          <label className="item">
            <span className="t">
              1 {asset === 'XAU' ? 'gram' : a.unit} kaç TL?
              <small>{loadingRate ? 'Kur getiriliyor…' : noRate && !rateTouched ? 'Bu tarihin kuru bulunamadı, elle yaz' : 'O günün kuru otomatik gelir, değiştirebilirsin'}</small>
            </span>
            <input
              className="mini"
              style={{ width: 110 }}
              inputMode="decimal"
              value={rateStr}
              onChange={(e) => {
                setRateStr(e.target.value)
                setRateTouched(true)
              }}
            />
          </label>
        )}
      </div>
      {asset !== 'TRY' && amount > 0 && rate > 0 && (
        <p className="small-note">
          O günkü değeri: <b>{money(amount * rate, 'TRY', { decimals: true })}</b>
        </p>
      )}

      <div className="group-title">Not (isteğe bağlı)</div>
      <input className="field" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ör. Kapalıçarşı, bilezik…" />

      {initial && (
        <button className="btn block outline" style={{ color: 'var(--red)', marginTop: 24 }} onClick={() => setConfirmDel(true)}>
          <Trash2 size={17} style={{ verticalAlign: -3 }} /> Bu kaydı sil
        </button>
      )}
      {confirmDel && initial && (
        <Confirm
          title="Kayıt silinsin mi?"
          ok="Sil"
          danger
          onClose={() => setConfirmDel(false)}
          onOk={() => {
            commit(removeRow('savings', initial.id))
            onClose()
          }}
        />
      )}
    </Page>
  )
}
