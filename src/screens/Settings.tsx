import { Bell, ChevronRight, Database, Download, LogOut, Palette, Tags, Upload, User, FileSpreadsheet, Plus } from 'lucide-react'
import { useEffect, useState } from 'react'
import { deleteCategory, uid, upsertRow } from '../lib/ops'
import { getRates, peekRates, rateOf, type Rates } from '../lib/fx'
import { buildReport, deliver, fileName, makePdf, makeXlsx, preloadPdf } from '../lib/report'
import { disablePush, enablePush, getPushState, isIOS, testNotification, type PushState } from '../lib/push'
import { signOut, supabase } from '../lib/supabase'
import { type Category, type DB, type Kind } from '../shared/core'
import { clearLocalCopies, useStore } from '../store'
import { Confirm, Page, Radio, Sheet, Switch } from '../ui'
import { SecuritySection } from './Security'

const LATE_OPTIONS = [
  [1, 'Her gün'],
  [2, '2 günde bir'],
  [3, '3 günde bir'],
  [7, 'Haftada bir'],
  [0, 'Kapalı'],
].map(([v, t]) => (
  <option key={v} value={v}>
    {t}
  </option>
))

export function SettingsScreen() {
  const { db, setSettings, flushNow, toast } = useStore()
  const s = db.settings
  /** Çıkış istendi ama buluta gidememiş bu kadar değişiklik var. */
  const [unsent, setUnsent] = useState(0)
  const [page, setPage] = useState<'cats' | null>(null)
  const [push, setPush] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const [email, setEmail] = useState<string | null>(null)
  const [restore, setRestore] = useState<DB | null>(null)
  const [csvOpen, setCsvOpen] = useState(false)

  useEffect(() => {
    void getPushState().then(setPush)
    void supabase?.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? null))
  }, [])

  const leave = async () => {
    clearLocalCopies()
    await signOut().catch(() => {})
    location.reload()
  }

  const togglePush = async () => {
    setBusy(true)
    try {
      if (push === 'on') {
        await disablePush()
        setPush('off')
      } else {
        const r = await enablePush()
        setPush(r)
        if (r === 'on') toast('Bildirimler bu cihazda açıldı')
      }
    } catch (e) {
      console.error(e)
      toast('Bildirim açılamadı: ' + (e instanceof Error ? e.message : String(e)))
    } finally {
      setBusy(false)
    }
  }

  const pushText: Record<PushState, string> = {
    on: 'Bu cihaza bildirim gelecek',
    off: 'Bu cihazda kapalı. Açmak için dokun.',
    denied: 'İzin reddedilmiş. iPhone Ayarlar → Bildirimler → Gelir Gider’den aç.',
    'not-installed': 'Önce Safari’de Paylaş → “Ana Ekrana Ekle” yap, uygulamayı oradan aç.',
    unsupported: 'Bu tarayıcı bildirim desteklemiyor.',
    'no-server': 'Bildirim sunucusu henüz bağlanmadı.',
  }

  const download = () => {
    const blob = new Blob([JSON.stringify({ app: 'gelir-gider', version: 1, exported_at: new Date().toISOString(), ...db }, null, 2)], {
      type: 'application/json',
    })
    void deliver(blob, `gelir-gider-yedek-${new Date().toISOString().slice(0, 10)}.json`)
  }

  const pickFile = () => {
    const inp = document.createElement('input')
    inp.type = 'file'
    inp.accept = 'application/json,.json'
    inp.onchange = async () => {
      const f = inp.files?.[0]
      if (!f) return
      try {
        const j = JSON.parse(await f.text())
        if (!Array.isArray(j.series) || !Array.isArray(j.categories)) throw new Error('Geçersiz yedek')
        setRestore({ ...j, entries: j.entries ?? [], payments: j.payments ?? [], savings: j.savings ?? [] })
      } catch {
        toast('Bu dosya bir yedek değil')
      }
    }
    inp.click()
  }

  return (
    <div className="screen">
      <div className="head">
      <div className="topbar">
        <h1>Ayarlar</h1>
      </div>
      </div>

      <div className="group-title">Bildirimler</div>
      <div className="list">
        <button className="item" onClick={togglePush} disabled={busy || push === 'not-installed' || push === 'no-server'}>
          <span className="ic">
            <Bell />
          </span>
          <span className="t">
            Bu cihazda bildirimler
            <small>{push ? pushText[push] : '…'}</small>
          </span>
          {(push === 'on' || push === 'off') && <Switch on={push === 'on'} onChange={() => void togglePush()} />}
        </button>
        <label className="item">
          <span className="t">
            Bildirim saati<small>Ödeme günü bu saatte hatırlatılır</small>
          </span>
          <input type="time" value={s.notify_time} onChange={(e) => e.target.value && setSettings({ notify_time: e.target.value })} />
        </label>
        <label className="item">
          <span className="t">Ne zaman?</span>
          <select value={s.days_before} onChange={(e) => setSettings({ days_before: Number(e.target.value) })}>
            <option value={0}>Sadece gününde</option>
            <option value={1}>1 gün önce</option>
            <option value={2}>2 gün önce</option>
            <option value={3}>3 gün önce</option>
          </select>
        </label>
        <div className="item">
          <span className="t">
            Ödenene kadar tekrarla<small>Aynı gün içinde, işaretleyene kadar</small>
          </span>
          <Switch on={s.repeat_enabled} onChange={(v) => setSettings({ repeat_enabled: v })} />
        </div>
        {s.repeat_enabled && (
          <>
            <label className="item">
              <span className="t">Tekrar aralığı</span>
              <select value={s.repeat_hours} onChange={(e) => setSettings({ repeat_hours: Number(e.target.value) })}>
                {[1, 2, 3, 4].map((h) => (
                  <option key={h} value={h}>
                    {h} saatte bir
                  </option>
                ))}
              </select>
            </label>
            <label className="item">
              <span className="t">En geç saat</span>
              <input type="time" value={s.repeat_until} onChange={(e) => e.target.value && setSettings({ repeat_until: e.target.value })} />
            </label>
          </>
        )}
        <label className="item">
          <span className="t">
            Ödenmeyen giderler<small>Günü geçince bildirim saatinde hatırlatılır</small>
          </span>
          <select value={s.overdue_expense_every} onChange={(e) => setSettings({ overdue_expense_every: Number(e.target.value) })}>
            {LATE_OPTIONS}
          </select>
        </label>
        <label className="item">
          <span className="t">
            Gelmeyen gelirler<small>Günü geçince bildirim saatinde hatırlatılır</small>
          </span>
          <select value={s.overdue_income_every} onChange={(e) => setSettings({ overdue_income_every: Number(e.target.value) })}>
            {LATE_OPTIONS}
          </select>
        </label>
        {push === 'on' && (
          <button className="item" onClick={() => void testNotification()}>
            <span className="t" style={{ color: 'var(--primary-2)' }}>
              Deneme bildirimi gönder
            </span>
          </button>
        )}
      </div>

      <div className="group-title">Genel</div>
      <div className="list">
        <button className="item" onClick={() => setPage('cats')}>
          <span className="ic">
            <Tags />
          </span>
          <span className="t">Kategoriler</span>
          <ChevronRight className="chevron" />
        </button>
        <label className="item">
          <span className="ic">
            <Palette />
          </span>
          <span className="t">Tema</span>
          <select value={s.theme} onChange={(e) => setSettings({ theme: e.target.value as DB['settings']['theme'] })}>
            <option value="system">Sistem</option>
            <option value="dark">Koyu</option>
            <option value="light">Açık</option>
          </select>
        </label>
      </div>

      <div className="group-title">Veri</div>
      <div className="list">
        <button className="item" onClick={download}>
          <span className="ic">
            <Download />
          </span>
          <span className="t">
            Yedeği indir<small>Tüm kayıtların tek dosyada (JSON)</small>
          </span>
        </button>
        <button className="item" onClick={pickFile}>
          <span className="ic">
            <Upload />
          </span>
          <span className="t">
            Yedekten geri yükle<small>Mevcut kayıtların yerine yedektekiler gelir</small>
          </span>
        </button>
        <button className="item" onClick={() => setCsvOpen(true)}>
          <span className="ic">
            <FileSpreadsheet />
          </span>
          <span className="t">
            Rapor al (PDF / Excel)<small>Seçtiğin tarih aralığındaki kayıtlar, düzenli tablo halinde</small>
          </span>
        </button>
      </div>

      {supabase && <SecuritySection />}

      <div className="group-title">Hesap</div>
      <div className="list">
        <div className="item">
          <span className="ic">
            {supabase ? <User /> : <Database />}
          </span>
          <span className="t">
            {supabase ? (email ?? '…') : 'Yerel mod'}
            <small>{supabase ? 'Veriler bulutta saklanıyor. Yeni telefonda bu hesapla giriş yapman yeterli.' : 'Veriler sadece bu cihazda.'}</small>
          </span>
        </div>
        {supabase && (
          <button
            className="item"
            onClick={() => void flushNow().then((n) => (n > 0 ? setUnsent(n) : leave()))}
          >
            <span className="ic" style={{ background: 'var(--red)' }}>
              <LogOut />
            </span>
            <span className="t">Çıkış yap</span>
          </button>
        )}
      </div>
      {isIOS() && <p className="small-note">İpucu: Uygulamayı Safari'de açıp Paylaş → "Ana Ekrana Ekle" ile kurduysan tam ekran çalışır ve bildirim alabilir.</p>}

      {page === 'cats' && <CategoryManager onClose={() => setPage(null)} />}
      {csvOpen && <ReportExport onClose={() => setCsvOpen(false)} />}
      {unsent > 0 && (
        <Confirm
          title="Çıkış yapılsın mı?"
          text={`${unsent} değişiklik henüz buluta gidemedi. Şimdi çıkarsan kaybolur.`}
          ok="Yine de çık"
          danger
          onClose={() => setUnsent(0)}
          onOk={() => void leave()}
        />
      )}
      {restore && <RestoreConfirm data={restore} onClose={() => setRestore(null)} />}
    </div>
  )
}

function RestoreConfirm({ data, onClose }: { data: DB; onClose: () => void }) {
  const { replaceAll, toast } = useStore()
  return (
    <Confirm
      title="Yedek geri yüklensin mi?"
      text={`${data.series.length} kayıt, ${data.payments.length} ödeme yüklenecek. Şu anki tüm kayıtların silinip yedektekiler yazılacak.`}
      ok="Geri yükle"
      danger
      onClose={onClose}
      onOk={() => {
        replaceAll(data)
          .then(() => toast('Yedek geri yüklendi'))
          .catch((e) => {
            console.error(e)
            toast('Geri yükleme tamamlanamadı, kayıtların silinmedi. İnternetini kontrol edip tekrar dene.')
          })
      }}
    />
  )
}

function ReportExport({ onClose }: { onClose: () => void }) {
  const { db, today, toast } = useStore()
  const [from, setFrom] = useState(today.slice(0, 4) + '-01-01')
  const [to, setTo] = useState(today.slice(0, 4) + '-12-31')
  const [kind, setKind] = useState<'all' | Kind>('all')
  const [busy, setBusy] = useState(false)
  const [rates, setRates] = useState<Rates | null>(() => peekRates(today))
  // Paylaş menüsü dokunuşa hemen yanıt vermeli; kütüphane, yazı tipi ve kur önceden hazırlanır.
  useEffect(() => {
    void preloadPdf().catch(() => {})
    void getRates(today).then((r) => r && setRates(r))
  }, [today])

  const run = async (type: 'pdf' | 'xlsx') => {
    if (busy) return
    setBusy(true)
    try {
      const r = rates ?? (await getRates(today))
      const report = buildReport(db, from, to, kind, (c) => rateOf(r, c))
      if (report.rates.some((x) => !isFinite(x.rate))) {
        toast('Döviz kuru alınamadı, internet bağlantını kontrol et')
        return
      }
      const blob = type === 'pdf' ? makePdf(report, await preloadPdf()) : await makeXlsx(report)
      await deliver(blob, fileName(report, type))
      onClose()
    } catch (e) {
      console.error(e)
      toast('Rapor oluşturulamadı')
    } finally {
      setBusy(false)
    }
  }
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: '4px 4px 14px' }}>Rapor al</h3>
      <div className="list">
        <label className="item">
          <span className="t">Başlangıç</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="item">
          <span className="t">Bitiş</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="item">
          <span className="t">Tür</span>
          <select value={kind} onChange={(e) => setKind(e.target.value as 'all' | Kind)}>
            <option value="all">Gelir ve gider</option>
            <option value="expense">Sadece gider</option>
            <option value="income">Sadece gelir</option>
          </select>
        </label>
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 10 }}>
        <button className="btn primary" style={{ flex: 1, width: 'auto', marginTop: 0 }} disabled={busy} onClick={() => void run('pdf')}>
          PDF olarak
        </button>
        <button className="btn outline" style={{ flex: 1, width: 'auto', marginTop: 0 }} disabled={busy} onClick={() => void run('xlsx')}>
          Excel olarak
        </button>
      </div>
    </Sheet>
  )
}

const COLORS = ['#EC4899', '#EF4444', '#F97316', '#F59E0B', '#EAB308', '#22C55E', '#10B981', '#06B6D4', '#3B82F6', '#6366F1', '#8B5CF6', '#64748B', '#6B7280']

function CategoryManager({ onClose }: { onClose: () => void }) {
  const { db, commit } = useStore()
  const [kind, setKind] = useState<Kind>('expense')
  const [edit, setEdit] = useState<Category | null>(null)
  const [del, setDel] = useState<Category | null>(null)
  const cats = db.categories.filter((c) => c.kind === kind).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'tr'))
  const usage = (id: string) => db.series.filter((s) => s.category_id === id).length

  return (
    <Page
      title="Kategoriler"
      left={
        <button className="link-btn" onClick={onClose}>
          Kapat
        </button>
      }
    >
      <div className="seg">
        <button className={kind === 'expense' ? 'on' : ''} onClick={() => setKind('expense')}>
          Gider
        </button>
        <button className={kind === 'income' ? 'on' : ''} onClick={() => setKind('income')}>
          Gelir
        </button>
      </div>
      <div className="list">
        <button className="item" onClick={() => setEdit({ id: '', kind, name: '', color: COLORS[8], sort: 50 })}>
          <span className="ic">
            <Plus />
          </span>
          <span className="t">Kategori ekle</span>
        </button>
        {cats.map((c) => (
          <button className="item" key={c.id} onClick={() => setEdit(c)}>
            <span className="dot" style={{ background: c.color, width: 16, height: 16, margin: '0 10px' }} />
            <span className="t">
              {c.name}
              <small>{usage(c.id)} kayıt</small>
            </span>
            <ChevronRight className="chevron" />
          </button>
        ))}
      </div>

      {edit && (
        <Sheet onClose={() => setEdit(null)}>
          <h3 style={{ margin: '4px 4px 14px' }}>{edit.id ? 'Kategoriyi düzenle' : 'Yeni kategori'}</h3>
          <input className="field" placeholder="Ad" value={edit.name} autoFocus onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <div className="group-title">Renk</div>
          <div className="swatches">
            {COLORS.map((col) => (
              <button key={col} className={edit.color === col ? 'on' : ''} style={{ background: col }} onClick={() => setEdit({ ...edit, color: col })} />
            ))}
          </div>
          <div className="btn-row">
            {edit.id && (
              <button
                className="btn outline"
                style={{ color: 'var(--red)' }}
                onClick={() => {
                  setDel(edit)
                  setEdit(null)
                }}
              >
                Sil
              </button>
            )}
            <button
              className="btn primary"
              disabled={!edit.name.trim()}
              onClick={() => {
                commit(upsertRow('categories', { ...edit, id: edit.id || uid(), name: edit.name.trim() }))
                setEdit(null)
              }}
            >
              Kaydet
            </button>
          </div>
        </Sheet>
      )}
      {del && (
        <DeleteCategory
          cat={del}
          others={db.categories.filter((c) => c.kind === del.kind && c.id !== del.id)}
          onClose={() => setDel(null)}
          onDelete={(fallback) => commit(deleteCategory(db, del.id, fallback))}
        />
      )}
    </Page>
  )
}

function DeleteCategory({
  cat,
  others,
  onClose,
  onDelete,
}: {
  cat: Category
  others: Category[]
  onClose: () => void
  onDelete: (fallback: string | null) => void
}) {
  const [target, setTarget] = useState(others.find((c) => c.name === 'Diğer')?.id ?? others[0]?.id ?? null)
  return (
    <Sheet onClose={onClose}>
      <h3 style={{ margin: '4px 4px 6px' }}>"{cat.name}" silinsin mi?</h3>
      <p className="small-note">Bu kategorideki kayıtlar şuraya taşınsın:</p>
      <div className="list">
        {others.map((c) => (
          <button key={c.id} className="item" onClick={() => setTarget(c.id)}>
            <span className="dot" style={{ background: c.color, width: 14, height: 14 }} />
            <span className="t">{c.name}</span>
            <Radio on={target === c.id} />
          </button>
        ))}
      </div>
      <div className="btn-row">
        <button className="btn outline" onClick={onClose}>
          Vazgeç
        </button>
        <button
          className="btn danger"
          onClick={() => {
            onDelete(target)
            onClose()
          }}
        >
          Sil
        </button>
      </div>
    </Sheet>
  )
}
