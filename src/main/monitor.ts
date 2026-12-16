import { EventEmitter } from 'node:events'
import { API, NaverApiError, articleLink, cleanKeywords, matchArticle, parseArticles, type Article } from '@shared/naver'
import type { CafeStatus, CafeTarget, Hit, MonitorState } from '@shared/types'
import { cursorKey, type Store } from './store'

export const PER_PAGE = 50
/** 한 번 확인할 때 카페당 최대 몇 쪽까지 거슬러 볼지 (50 × 10 = 500글). 큰 카페(맘스홀릭 등)는 18분에 200글이 올라온다. */
export const MAX_PAGES = 10
/** 카페 사이 쉬는 시간. 네이버에 몰아서 요청하지 않게. */
const GAP_MS = 1200

export interface MonitorDeps {
  fetchJson(url: string): Promise<unknown>
  store: Store
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

/**
 * 정해진 간격마다 카페 최신 글을 읽고, 마지막으로 본 글 이후의 글 중 키워드에 걸린 것을 찾는다.
 * 카페를 처음 볼 때는 지금 글들을 기준점으로만 잡고 알리지 않는다(예전 글이 한꺼번에 뜨지 않게).
 *
 * 이벤트: 'hits' (새로 찾은 글 Hit[]), 'state' (MonitorState)
 */
export class Monitor extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private running = false
  private checking = false
  private lastCheckedAt?: number
  private nextCheckAt?: number
  private status: Record<string, CafeStatus> = {}
  loggedIn = false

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
      cafeStatus: this.status,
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

  async checkNow(): Promise<Hit[]> {
    if (this.checking) return []
    this.checking = true
    if (this.timer) clearTimeout(this.timer)
    this.emitState()
    const found: Hit[] = []
    try {
      const cafes = this.deps.store.settings.cafes.filter((c) => c.enabled)
      for (let i = 0; i < cafes.length; i++) {
        if (i > 0) await this.sleep(GAP_MS)
        const cafe = cafes[i]
        try {
          found.push(...(await this.checkCafe(cafe)))
          this.status[cafe.id] = { state: 'ok', checkedAt: this.now() }
        } catch (e) {
          const err = e instanceof NaverApiError ? e : null
          this.status[cafe.id] = {
            state: 'error',
            message: err?.message ?? (e instanceof Error ? e.message : String(e)),
            needLogin: err?.needLogin,
            at: this.now(),
          }
        }
        this.emitState()
      }
      const fresh = this.deps.store.addHits(found)
      if (fresh.length) this.emit('hits', fresh)
      this.lastCheckedAt = this.now()
      return fresh
    } finally {
      this.checking = false
      if (this.running) this.schedule()
      else this.emitState()
    }
  }

  /** 카페 한 곳: 마지막으로 본 글 이후의 글을 읽고 걸린 글을 Hit 으로. */
  async checkCafe(cafe: CafeTarget): Promise<Hit[]> {
    const { store } = this.deps
    const key = cursorKey(cafe)
    const cursor = store.getCursor(key)

    const fresh: Article[] = []
    let top = cursor ?? 0
    for (let page = 1; page <= MAX_PAGES; page++) {
      const { articles, hasNext } = parseArticles(await this.deps.fetchJson(API.articles(cafe.cafeId, page, PER_PAGE, cafe.menuId)))
      for (const a of articles) top = Math.max(top, a.articleId)
      if (cursor === undefined) break // 처음: 기준점만 잡는다
      const newer = articles.filter((a) => a.articleId > cursor)
      fresh.push(...newer)
      // 이 쪽이 전부 새 글이면 더 앞쪽에도 새 글이 있을 수 있다
      if (newer.length < articles.length || !hasNext) break
      if (page < MAX_PAGES) await this.sleep(400)
    }
    if (top !== cursor) store.setCursor(key, top)
    if (cursor === undefined) return []

    const { keywords, matchWriter } = store.settings
    const kws = cleanKeywords(keywords)
    const found = this.now()
    const hits: Hit[] = []
    for (const a of fresh) {
      const matched = matchArticle(a, kws, matchWriter)
      if (!matched) continue
      hits.push({
        key: `${cafe.cafeId}:${a.articleId}`,
        cafeId: cafe.cafeId,
        cafeName: cafe.cafeName,
        articleId: a.articleId,
        subject: a.subject,
        writer: a.writer,
        menuName: a.menuName,
        writtenAt: a.writtenAt,
        foundAt: found,
        link: articleLink(cafe, a.articleId),
        matched,
        read: false,
      })
    }
    return hits
  }
}
