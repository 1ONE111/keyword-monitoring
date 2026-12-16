import { EventEmitter } from 'node:events'
import { cleanKeywords, matchArticle } from '@shared/naver'
import type { Hit, MonitorState, Target, TargetStatus } from '@shared/types'
import { SourceError, cursorKey, readTarget, type Net } from './sources'
import type { Store } from './store'

/** 대상 사이 쉬는 시간. 한 사이트에 몰아서 요청하지 않게. */
const GAP_MS = 1200

export interface MonitorDeps {
  net: Net
  store: Store
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/**
 * 정해진 간격마다 감시 대상의 최근 글을 읽고, 마지막으로 본 글 이후의 글 중 키워드에 걸린 것을 찾는다.
 * 대상을 처음 볼 때는 지금 글들을 기준점으로만 잡고 알리지 않는다(예전 글이 한꺼번에 뜨지 않게).
 *
 * 이벤트: 'hits' (새로 찾은 글 Hit[]), 'state' (MonitorState)
 */
export class Monitor extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private running = false
  private checking = false
  private lastCheckedAt?: number
  private nextCheckAt?: number
  private status: Record<string, TargetStatus> = {}
  loggedIn = { naver: false, instagram: false }

  private readonly now: () => number
  private readonly sleep: (ms: number) => Promise<void>

  constructor(private readonly deps: MonitorDeps) {
    super()
    this.now = deps.now ?? Date.now
    this.sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  }

  get state(): MonitorState {
    return {
      running: this.running,
      checking: this.checking,
      lastCheckedAt: this.lastCheckedAt,
      nextCheckAt: this.nextCheckAt,
      status: this.status,
      loggedIn: this.loggedIn,
    }
  }

  private emitState() {
    this.emit('state', this.state)
  }

  start() {
    this.running = true
    void this.checkNow()
  }

  stop() {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.nextCheckAt = undefined
    this.emitState()
  }

  /** 간격이 바뀌었을 때 다음 확인 시각을 다시 잡는다. */
  reschedule() {
    if (!this.running || this.checking) return
    this.schedule()
  }

  private schedule() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    // 0 = 자동 확인 끔. 새로고침 버튼을 누를 때만 확인한다
    if (this.deps.store.settings.intervalMin <= 0) {
      this.nextCheckAt = undefined
      this.emitState()
      return
    }
    const min = Math.max(1, this.deps.store.settings.intervalMin)
    // 매번 같은 초에 몰리지 않게 ±10% 흔든다
    const ms = min * 60_000 * (0.9 + Math.random() * 0.2)
    this.nextCheckAt = this.now() + ms
    this.timer = setTimeout(() => void this.checkNow(), ms)
    this.emitState()
  }

  /** 전부 확인. only 를 주면 그 대상만 (로그인·보안 확인 직후). */
  async checkNow(only?: string): Promise<Hit[]> {
    if (this.checking) return []
    this.checking = true
    if (this.timer) clearTimeout(this.timer)
    this.emitState()
    const found: Hit[] = []
    try {
      const targets = this.deps.store.settings.targets.filter((t) => t.enabled && (!only || t.id === only))
      for (let i = 0; i < targets.length; i++) {
        if (i > 0) await this.sleep(GAP_MS)
        const t = targets[i]
        try {
          found.push(...(await this.checkTarget(t)))
          this.status[t.id] = { state: 'ok', checkedAt: this.now() }
        } catch (e) {
          const opts = e instanceof SourceError ? e.opts : {}
          this.status[t.id] = {
            state: 'error',
            message: e instanceof Error ? e.message : String(e),
            needLogin: opts.needLogin,
            needVerify: opts.needVerify,
            at: this.now(),
          }
        }
        this.emitState()
      }
      const fresh = this.deps.store.addHits(found)
      if (fresh.length) this.emit('hits', fresh)
      if (!only) this.lastCheckedAt = this.now()
      return fresh
    } finally {
      this.checking = false
      if (this.running) this.schedule()
      else this.emitState()
    }
  }

  /** 대상 한 곳: 마지막으로 본 글 이후의 글을 읽고 걸린 글을 Hit 으로. */
  async checkTarget(t: Target): Promise<Hit[]> {
    const { store } = this.deps
    const key = cursorKey(t)
    const cursor = store.getCursor(key)
    const { posts, top } = await readTarget(t, this.deps.net, cursor, this.sleep)
    if (top > (cursor ?? 0)) store.setCursor(key, top)
    if (cursor === undefined) return [] // 처음: 기준점만 잡는다

    const { keywords, matchWriter } = store.settings
    const kws = cleanKeywords(keywords)
    const at = this.now()
    const seen = new Set<string>()
    const hits: Hit[] = []
    for (const p of posts) {
      if (p.num <= cursor || seen.has(p.postId)) continue
      seen.add(p.postId)
      const matched = matchArticle({ subject: p.text ?? p.subject, writer: p.writer }, kws, matchWriter)
      if (!matched) continue
      hits.push({
        key: `${t.kind}:${p.postId}`,
        kind: t.kind,
        source: t.name,
        subject: p.subject,
        writer: p.writer,
        menuName: p.menuName,
        writtenAt: p.writtenAt,
        foundAt: at,
        link: p.link,
        matched,
        read: false,
      })
    }
    return hits
  }
}
