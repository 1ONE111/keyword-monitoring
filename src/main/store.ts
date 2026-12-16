import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { DEFAULT_SETTINGS, type Hit, type Settings, type Target } from '@shared/types'
import { cursorKey } from './sources'

/** 위젯에 남겨 둘 최대 글 수. */
export const MAX_HITS = 300

interface Data {
  version: 2
  settings: Settings
  hits: Hit[]
  /** cursorKey(대상) → 마지막으로 본 글 번호 (인스타는 올린 시각) */
  cursors: Record<string, number>
}

/** 설정·찾은 글·확인 위치를 JSON 한 파일에 저장한다. */
export class Store {
  private data: Data

  constructor(private readonly file: string) {
    this.data = this.load()
  }

  private load(): Data {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<Data> & { settings?: { cafes?: OldCafe[] } }
      const settings = { ...DEFAULT_SETTINGS, ...raw.settings }
      // v1(네이버 카페만) → v2
      if (raw.settings?.cafes && !raw.settings.targets) settings.targets = raw.settings.cafes.map(fromOldCafe)
      delete (settings as { cafes?: unknown }).cafes
      const hits = (Array.isArray(raw.hits) ? raw.hits : []).map((h) => {
        const old = h as Hit & { cafeName?: string }
        return old.source ? old : { ...old, kind: 'naver' as const, source: old.cafeName ?? '', key: `naver:${old.key}` }
      })
      return { version: 2, settings, hits, cursors: raw.cursors ?? {} }
    } catch {
      return { version: 2, settings: { ...DEFAULT_SETTINGS }, hits: [], cursors: {} }
    }
  }

  private save() {
    mkdirSync(dirname(this.file), { recursive: true })
    const tmp = `${this.file}.tmp`
    writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8')
    renameSync(tmp, this.file)
  }

  get settings(): Settings {
    return this.data.settings
  }

  get hits(): Hit[] {
    return this.data.hits
  }

  setSettings(patch: Partial<Settings>): Settings {
    this.data.settings = { ...this.data.settings, ...patch }
    // 지운 대상의 확인 위치는 버린다
    const live = new Set(this.data.settings.targets.map(cursorKey))
    for (const k of Object.keys(this.data.cursors)) if (!live.has(k)) delete this.data.cursors[k]
    this.save()
    return this.data.settings
  }

  getCursor(key: string): number | undefined {
    return this.data.cursors[key]
  }

  setCursor(key: string, articleId: number) {
    this.data.cursors[key] = articleId
    this.save()
  }

  /** 새 글을 앞에 붙인다(이미 있는 글은 건너뜀). 실제로 들어간 글만 돌려준다. */
  addHits(hits: Hit[]): Hit[] {
    const have = new Set(this.data.hits.map((h) => h.key))
    const fresh = hits.filter((h) => !have.has(h.key))
    if (!fresh.length) return []
    this.data.hits = [...fresh, ...this.data.hits]
      .sort((a, b) => b.foundAt - a.foundAt || b.writtenAt - a.writtenAt)
      .slice(0, MAX_HITS)
    this.save()
    return fresh
  }

  markRead(keys: string[] | 'all') {
    const set = keys === 'all' ? null : new Set(keys)
    for (const h of this.data.hits) if (!set || set.has(h.key)) h.read = true
    this.save()
  }

  clearHits() {
    this.data.hits = []
    this.save()
  }
}

interface OldCafe {
  id: string
  inputUrl: string
  cafeId: number
  cafeUrl: string
  cafeName: string
  menuId?: number
  menuName?: string
  enabled: boolean
}

const fromOldCafe = ({ cafeName, ...c }: OldCafe): Target => ({ ...c, kind: 'naver', name: cafeName })
