import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Monitor, PER_PAGE } from '../src/main/monitor'
import { Store } from '../src/main/store'
import type { CafeTarget } from '@shared/types'

const cafe: CafeTarget = { id: 'c1', inputUrl: '', cafeId: 77, cafeUrl: 'abc', cafeName: '테스트카페', enabled: true }

/** 글 번호 1..n 이 있는 카페. 최신 글이 먼저. */
function fakeCafe() {
  const posts: { articleId: number; subject: string; writerNickname: string }[] = []
  const calls: string[] = []
  const add = (subject: string, writer = 'w') => posts.unshift({ articleId: posts.length + 1, subject, writerNickname: writer })
  const fetchJson = async (url: string) => {
    calls.push(url)
    const u = new URL(url)
    const page = Number(u.searchParams.get('search.page'))
    const slice = posts.slice((page - 1) * PER_PAGE, page * PER_PAGE)
    return {
      message: {
        status: '200',
        result: {
          cafeName: '테스트카페',
          hasNext: posts.length > page * PER_PAGE,
          articleList: slice.map((p) => ({ ...p, menuName: '자유', writeDateTimestamp: 1000 + p.articleId })),
        },
      },
    }
  }
  return { add, fetchJson, calls }
}

function setup(keywords: string[] = ['체험단']) {
  const store = new Store(join(mkdtempSync(join(tmpdir(), 'cm-')), 'data.json'))
  store.setSettings({ cafes: [cafe], keywords, matchWriter: true })
  const fake = fakeCafe()
  const monitor = new Monitor({ fetchJson: fake.fetchJson, store, sleep: async () => {} })
  return { store, fake, monitor }
}

describe('Monitor', () => {
  it('does not announce what was already there', async () => {
    const { fake, monitor, store } = setup()
    fake.add('예전 체험단 글')
    expect(await monitor.checkNow()).toEqual([])
    expect(store.getCursor('77:0')).toBe(1)
  })

  it('announces new posts that match, with link', async () => {
    const { fake, monitor } = setup()
    fake.add('예전 글')
    await monitor.checkNow()
    fake.add('스파클 체험단 후기')
    fake.add('상관없는 글')
    fake.add('그냥 글', '체험단장')
    const hits = await monitor.checkNow()
    expect(hits.map((h) => h.subject).sort()).toEqual(['그냥 글', '스파클 체험단 후기'])
    expect(hits[0].link).toMatch(/^https:\/\/cafe\.naver\.com\/abc\/\d+$/)
    expect(await monitor.checkNow()).toEqual([]) // 같은 글은 다시 알리지 않는다
  })

  it('reads back several pages on a busy cafe', async () => {
    const { fake, monitor } = setup([])
    fake.add('기준')
    await monitor.checkNow()
    for (let i = 0; i < 120; i++) fake.add(`글 ${i}`)
    const hits = await monitor.checkNow()
    expect(hits).toHaveLength(120)
    expect(fake.calls.filter((u) => u.includes('search.page=3'))).toHaveLength(1)
  })

  it('records an error per cafe and keeps going', async () => {
    const store = new Store(join(mkdtempSync(join(tmpdir(), 'cm-')), 'data.json'))
    store.setSettings({ cafes: [cafe] })
    const monitor = new Monitor({
      store,
      sleep: async () => {},
      fetchJson: async () => ({ message: { status: '500', error: { code: '0004', msg: '카페 멤버만 볼 수 있습니다.' } } }),
    })
    await monitor.checkNow()
    expect(monitor.state.cafeStatus.c1).toMatchObject({ state: 'error', needLogin: true, message: '카페 멤버만 볼 수 있습니다.' })
  })

  it('in manual mode checks only when asked', async () => {
    const { fake, monitor, store } = setup([])
    store.setSettings({ intervalMin: 0 })
    fake.add('기준')
    monitor.start()
    await new Promise((r) => setTimeout(r, 10))
    expect(monitor.state.nextCheckAt).toBeUndefined()
    fake.add('새 글')
    expect(await monitor.checkNow()).toHaveLength(1)
    expect(monitor.state.nextCheckAt).toBeUndefined()
    monitor.stop()
  })

  it('keeps hits, read state and settings on disk', async () => {
    const { fake, monitor, store } = setup()
    fake.add('a')
    await monitor.checkNow()
    fake.add('체험단 b')
    const [h] = await monitor.checkNow()
    store.markRead([h.key])
    const again = new Store((store as unknown as { file: string }).file)
    expect(again.hits[0]).toMatchObject({ subject: '체험단 b', read: true })
    expect(again.settings.keywords).toEqual(['체험단'])
  })
})
