import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { backend, isRejected } from './lib/backend'
import { applyMutation, DEFAULT_CATEGORIES, emptyMutation, restoreMutations, uid, type Mutation } from './lib/ops'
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
  /** Bekleyenleri hemen göndermeyi dener; gönderilemeyen sayısını döner. */
  flushNow: () => Promise<number>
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
    return j && j.user === user && j.db ? { ...EMPTY, ...j.db, settings: { ...DEFAULT_SETTINGS, ...j.db.settings } } : null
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

function applyQueue(db: DB, items: QueueItem[]): DB {
  let out = db
  for (const it of items) out = it.t === 'm' ? applyMutation(out, it.m) : { ...out, settings: it.s }
  return out
}

export function StoreProvider({ children, user = 'local' }: { children: ReactNode; user?: string }) {
  const cloud = backend.mode === 'cloud'
  // Telefondaki son kopya varsa uygulama beklemeden onunla açılır, güncel veri arkadan gelir.
  const [boot] = useState<DB | null>(() => {
    const cached = cloud ? readCache(user) : null
    return cached && applyQueue(cached, readQueue(user))
  })
  const [db, setDb] = useState<DB>(boot ?? EMPTY)
  const dbRef = useRef(db)
  const [status, setStatus] = useState<StoreValue['status']>(boot ? 'ready' : 'loading')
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
  /** Sürmekte olan yüklemeler: bu sırada yapılan değişiklikler burada birikir ki gelen eski veri onları silmesin. */
  const loads = useRef(new Set<QueueItem[]>())
  const loadSeq = useRef(0)
  const loadRef = useRef<() => Promise<void>>(async () => {})
  const retryLater = useCallback(() => {
    window.clearTimeout(retryTimer.current)
    retryTimer.current = window.setTimeout(() => void loadRef.current(), 20_000)
  }, [])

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
      // Aşağıdaki "flushing.current = run()" ataması önce yapılsın; yoksa kuyruk boşken kilit takılı kalır ve bir daha gönderilmez.
      await Promise.resolve()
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
          if (!isRejected(e)) {
            setOffline(true)
            retryLater()
            break
          }
          // Sunucu kabul etmedi: bu işlemi bırak, gerçek veriyi yeniden yükle.
          console.error(e)
          toast('Bir değişiklik kaydedilemedi, son hâli yüklendi.')
          needReload = true
          for (const l of loads.current) if (l.some((x) => x.id === it.id)) l.splice(0, l.length, ...l.filter((x) => x.id !== it.id))
        }
        const rest = readQueue(user).filter((x) => x.id !== it.id)
        writeQueue(user, rest)
        setPending(rest.length)
      }
      flushing.current = null
      if (needReload) void loadRef.current()
    }
    flushing.current = run()
    return flushing.current
  }, [user, toast, retryLater])

  const enqueue = useCallback(
    (it: QueueItem) => {
      const items = [...readQueue(user), it]
      writeQueue(user, items)
      setPending(items.length)
      for (const l of loads.current) l.push(it)
      void flush()
    },
    [user, flush],
  )

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setStatus((s) => (s === 'ready' ? s : 'loading'))
    // Önce bekleyenleri gönder ki yeniden yükleme onları ezmesin.
    if (readQueue(user).length && navigator.onLine) await flush()
    // Yükleme sürerken yapılan işlemler de buraya eklenir (bkz. enqueue).
    const during = readQueue(user)
    loads.current.add(during)
    try {
      if (cloud && !navigator.onLine) throw new Error('İnternet yok')
      let loaded = await backend.load()
      // Bu sırada daha yeni bir yükleme başladıysa sonucu o belirler.
      if (seq !== loadSeq.current) return
      if (loaded.categories.length === 0 && during.length === 0) {
        // İlk açılış: varsayılan kategorileri oluştur.
        const m = emptyMutation()
        m.upsert.categories = DEFAULT_CATEGORIES.map((c) => ({ ...c, id: uid() }))
        loaded = applyMutation(loaded, m)
        await backend.apply(m, loaded)
      }
      // Gönderilemeyen ya da yükleme sırasında yapılan işlemler ekranda görünmeye devam etsin.
      const next = applyQueue(loaded, during)
      set(next)
      setToday(todayIn(next.settings.timezone))
      setLate(lateBefore(next.settings.timezone, next.settings.notify_time))
      setStatus('ready')
      setError(null)
      const waiting = readQueue(user).length > 0
      setOffline(waiting && !flushing.current)
      if (waiting) void flush()
    } catch (e) {
      if (seq !== loadSeq.current) return
      console.error(e)
      if (cloud && readCache(user)) {
        // Buluta ulaşılamadı: ekrandaki (telefondaki) son kopyayla devam, birazdan tekrar dene.
        setStatus('ready')
        setOffline(true)
        retryLater()
      } else {
        setError(e instanceof Error ? e.message : String((e as { message?: unknown })?.message ?? e))
        setStatus('error')
      }
    } finally {
      loads.current.delete(during)
    }
  }, [user, flush, set, cloud, retryLater])

  useEffect(() => {
    loadRef.current = load
  }, [load])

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
      if (cloud) void load()
    }
    document.addEventListener('visibilitychange', onVis)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVis)
      window.removeEventListener('online', onOnline)
      window.clearTimeout(retryTimer.current)
    }
  }, [load, cloud])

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

  /** Yedekten geri yükleme: yedeği yazar, sonra yedekte olmayanları siler (internet gerekir). */
  const replaceAll = useCallback(
    async (incoming: DB) => {
      await flush()
      if (readQueue(user).length) throw new Error('önce internete bağlan')
      const cur = dbRef.current
      const { add, clean } = restoreMutations(cur, incoming)
      const merged = applyMutation(cur, add)
      const next = { ...applyMutation(merged, clean), settings: { ...DEFAULT_SETTINGS, ...incoming.settings } }
      try {
        await backend.apply(add, merged)
        await backend.apply(clean, next)
        await backend.saveSettings(next.settings, next)
        loadSeq.current++ // Bu sırada başlamış bir yükleme eski veriyi geri getirmesin.
        set(next)
      } catch (e) {
        void loadRef.current() // Yarıda kaldıysa ekranda buluttaki gerçek hâl görünsün.
        throw e
      }
    },
    [flush, set, user],
  )

  const flushNow = useCallback(async () => {
    await flush()
    return readQueue(user).length
  }, [flush, user])

  const setHidden = (v: boolean) => {
    localStorage.setItem('gg-hidden', v ? '1' : '0')
    setHiddenState(v)
  }

  const value = useMemo<StoreValue>(
    () => ({ db, status, error, today, late, commit, setSettings, replaceAll, reload: load, flushNow, hidden, setHidden, toast, toastMsg, pending, offline }),
    [db, status, error, today, late, commit, setSettings, replaceAll, load, flushNow, hidden, toast, toastMsg, pending, offline],
  )
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useStore(): StoreValue {
  const v = useContext(Ctx)
  if (!v) throw new Error('StoreProvider yok')
  return v
}
