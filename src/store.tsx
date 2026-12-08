import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { backend } from './lib/backend'
import { applyMutation, DEFAULT_CATEGORIES, emptyMutation, uid, type Mutation } from './lib/ops'
import { DEFAULT_SETTINGS, lateBefore, todayIn, type DB, type Settings } from './shared/core'

interface StoreValue {
  db: DB
  status: 'loading' | 'ready' | 'error'
  error: string | null
  today: string
  /** Bu tarihten önceki ödenmemişler gecikmiştir (bildirim saati geçtiyse bugünküler de dahil). */
  late: string
  commit: (m: Mutation) => void
  setSettings: (patch: Partial<Settings>) => void
  replaceAll: (db: DB) => Promise<void>
  reload: () => void
  hidden: boolean
  setHidden: (v: boolean) => void
  toast: (msg: string) => void
  toastMsg: string | null
  /** Sunucuya henüz gidemeyen işlem sayısı (internet yokken birikir). */
  pending: number
  offline: boolean
}

const Ctx = createContext<StoreValue | null>(null)

const EMPTY: DB = { categories: [], series: [], entries: [], payments: [], savings: [], settings: { ...DEFAULT_SETTINGS } }

// ---------- Bekleyen işlemler ve son veri kopyası (telefonda saklanır) ----------

type QueueItem = { id: string; t: 'm'; m: Mutation } | { id: string; t: 's'; s: Settings }
const Q_KEY = 'gg-queue-v1'
const C_KEY = 'gg-cache-v1'

function readQueue(user: string): QueueItem[] {
  try {
    const j = JSON.parse(localStorage.getItem(Q_KEY) || 'null')
    return j && j.user === user && Array.isArray(j.items) ? j.items : []
  } catch {
    return []
  }
}
function writeQueue(user: string, items: QueueItem[]) {
  localStorage.setItem(Q_KEY, JSON.stringify({ user, items }))
}
function readCache(user: string): DB | null {
  try {
    const j = JSON.parse(localStorage.getItem(C_KEY) || 'null')
    return j && j.user === user ? j.db : null
  } catch {
    return null
  }
}
function writeCache(user: string, db: DB) {
  try {
    localStorage.setItem(C_KEY, JSON.stringify({ user, db }))
  } catch {
    /* yer yoksa önemli değil */
  }
}
export function clearLocalCopies() {
  localStorage.removeItem(Q_KEY)
  localStorage.removeItem(C_KEY)
}

function isNetworkError(e: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : String(e)
  return /fetch|network|load failed|timed? ?out|offline|connection/i.test(m)
}

function applyQueue(db: DB, items: QueueItem[]): DB {
  let out = db
  for (const it of items) out = it.t === 'm' ? applyMutation(out, it.m) : { ...out, settings: it.s }
  return out
}

export function StoreProvider({ children, user = 'local' }: { children: ReactNode; user?: string }) {
  const [db, setDb] = useState<DB>(EMPTY)
  const dbRef = useRef(db)
  const [status, setStatus] = useState<StoreValue['status']>('loading')
  const [error, setError] = useState<string | null>(null)
  const [hidden, setHiddenState] = useState(() => localStorage.getItem('gg-hidden') === '1')
  const [toastMsg, setToastMsg] = useState<string | null>(null)
  const [today, setToday] = useState(() => todayIn(DEFAULT_SETTINGS.timezone))
  const [late, setLate] = useState(() => lateBefore(DEFAULT_SETTINGS.timezone, DEFAULT_SETTINGS.notify_time))
  const [pending, setPending] = useState(() => readQueue(user).length)
  const [offline, setOffline] = useState(false)
  const toastTimer = useRef<number | undefined>(undefined)
  const flushing = useRef<Promise<void> | null>(null)
  const retryTimer = useRef<number | undefined>(undefined)
  const cloud = backend.mode === 'cloud'

  const toast = useCallback((msg: string) => {
    setToastMsg(msg)
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToastMsg(null), 3200)
  }, [])

  const set = useCallback(
    (next: DB) => {
      dbRef.current = next
      setDb(next)
      if (cloud) writeCache(user, next)
    },
    [cloud, user],
  )

  /** Bekleyen işlemleri sırayla sunucuya gönderir. İnternet yoksa bekletir, sonra tekrar dener. */
  const flush = useCallback((): Promise<void> => {
    if (flushing.current) return flushing.current
    const run = async () => {
      let needReload = false
      for (;;) {
        const items = readQueue(user)
        const it = items[0]
        if (!it) break
        try {
          if (it.t === 'm') await backend.apply(it.m, dbRef.current)
          else await backend.saveSettings(it.s, dbRef.current)
          setOffline(false)
        } catch (e) {
          if (isNetworkError(e)) {
            setOffline(true)
            window.clearTimeout(retryTimer.current)
            retryTimer.current = window.setTimeout(() => void flush(), 20000)
            break
          }
          // Sunucu kabul etmedi: bu işlemi bırak, gerçek veriyi yeniden yükle.
          console.error(e)
          toast('Bir değişiklik kaydedilemedi, son hâli yüklendi.')
          needReload = true
        }
        const rest = readQueue(user).filter((x) => x.id !== it.id)
        writeQueue(user, rest)
        setPending(rest.length)
      }
      flushing.current = null
      if (needReload) void load()
    }
    flushing.current = run()
    return flushing.current
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, toast])

  const enqueue = useCallback(
    (it: QueueItem) => {
      const items = [...readQueue(user), it]
      writeQueue(user, items)
      setPending(items.length)
      void flush()
    },
    [user, flush],
  )

  const load = useCallback(async () => {
    setStatus((s) => (s === 'ready' ? s : 'loading'))
    // Önce bekleyenleri gönder ki yeniden yükleme onları ezmesin.
    if (readQueue(user).length && navigator.onLine) await flush()
    try {
      let loaded = await backend.load()
      if (loaded.categories.length === 0 && readQueue(user).length === 0) {
        // İlk açılış: varsayılan kategorileri oluştur.
        const m = emptyMutation()
        m.upsert.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }))
        loaded = applyMutation(loaded, m)
        await backend.apply(m, loaded)
      }
      // Hâlâ gönderilemeyen işlemler varsa ekranda görünmeye devam etsin.
      const next = applyQueue(loaded, readQueue(user))
      set(next)
      setToday(todayIn(next.settings.timezone))
      setLate(lateBefore(next.settings.timezone, next.settings.notify_time))
      setStatus('ready')
      setError(null)
      setOffline(false)
    } catch (e) {
      console.error(e)
      const cached = cloud ? readCache(user) : null
      if (cached && isNetworkError(e)) {
        // İnternet yok: telefondaki son kopyayla aç.
        set(applyQueue(cached, []))
        setToday(todayIn(cached.settings.timezone))
        setLate(lateBefore(cached.settings.timezone, cached.settings.notify_time))
        setStatus('ready')
        setOffline(true)
      } else {
        setError(e instanceof Error ? e.message : String(e))
        setStatus('error')
      }
    }
  }, [user, flush, set, cloud])

  useEffect(() => {
    void load()
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        setToday(todayIn(dbRef.current.settings.timezone))
        setLate(lateBefore(dbRef.current.settings.timezone, dbRef.current.settings.notify_time))
        if (cloud) void load()
      }
    }
    const onOnline = () => {
      setOffline(false)
      void flush()
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('online', onOnline)
    }
  }, [load, flush, cloud])

  // Uygulama açıkken bildirim saati veya gece yarısı geçerse bugünküler kendiliğinden "Geciken"e geçsin.
  const { timezone, notify_time } = db.settings
  useEffect(() => {
    const tick = () => {
      setToday(todayIn(timezone))
      setLate(lateBefore(timezone, notify_time))
    }
    tick()
    const t = window.setInterval(tick, 30_000)
    return () => window.clearInterval(t)
  }, [timezone, notify_time])

  const commit = useCallback(
    (m: Mutation) => {
      set(applyMutation(dbRef.current, m))
      enqueue({ id: uid(), t: 'm', m })
    },
    [set, enqueue],
  )

  const setSettings = useCallback(
    (patch: Partial<Settings>) => {
      const s = { ...dbRef.current.settings, ...patch }
      set({ ...dbRef.current, settings: s })
      enqueue({ id: uid(), t: 's', s })
    },
    [set, enqueue],
  )

  /** Yedekten geri yükleme: mevcut her şeyi silip yedeği yazar (internet gerekir). */
  const replaceAll = useCallback(
    async (incoming: DB) => {
      await flush()
      const cur = dbRef.current
      const m = emptyMutation()
      m.remove = {
        payments: cur.payments.map((x) => x.id),
        entries: cur.entries.map((x) => x.id),
        savings: cur.savings.map((x) => x.id),
        series: cur.series.map((x) => x.id),
        categories: cur.categories.map((x) => x.id),
      }
      const cleared = applyMutation(cur, m)
      await backend.apply(m, cleared)
      const add = emptyMutation()
      add.upsert = {
        categories: incoming.categories,
        series: incoming.series,
        entries: incoming.entries,
        payments: incoming.payments,
        savings: incoming.savings ?? [],
      }
      const next = { ...applyMutation(cleared, add), settings: { ...DEFAULT_SETTINGS, ...incoming.settings } }
      await backend.apply(add, next)
      await backend.saveSettings(next.settings, next)
      set(next)
    },
    [flush, set],
  )

  const setHidden = (v: boolean) => {
    localStorage.setItem('gg-hidden', v ? '1' : '0')
    setHiddenState(v)
  }

  const value = useMemo<StoreValue>(
    () => ({ db, status, error, today, late, commit, setSettings, replaceAll, reload: load, hidden, setHidden, toast, toastMsg, pending, offline }),
    [db, status, error, today, late, commit, setSettings, replaceAll, load, hidden, toast, toastMsg, pending, offline],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): StoreValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('StoreProvider yok')
  return v
}
