import { useEffect, useState } from 'react'
import type { AppSnapshot, CafeApi } from '@shared/types'
import { getApi } from './api'

export function useApp(): { api: CafeApi; snap: AppSnapshot } | null {
  const [state, setState] = useState<{ api: CafeApi; snap: AppSnapshot } | null>(null)
  useEffect(() => {
    let off = () => {}
    let alive = true
    void getApi().then(async (api) => {
      const snap = await api.getSnapshot()
      if (!alive) return
      setState({ api, snap })
      off = api.onSnapshot((s) => setState({ api, snap: s }))
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  return state
}

/** 상대 시간 표시를 위해 30초마다 다시 그린다. */
export function useTick(ms = 30_000) {
  const [, set] = useState(0)
  useEffect(() => {
    const t = setInterval(() => set((n) => n + 1), ms)
    return () => clearInterval(t)
  }, [ms])
}
