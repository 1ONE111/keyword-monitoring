import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Monitor } from '../src/main/monitor'
import { PER_PAGE, SourceError, type Net } from '../src/main/sources'
import { Store } from '../src/main/store'
import type { Target } from '@shared/types'

const cafe: Target = { id: 'c1', kind: 'naver', inputUrl: '', cafeId: 77, cafeUrl: 'abc', name: '테스트카페', enabled: true }
const board: Target = { id: 'b1', kind: 'board', inputUrl: '', url: 'https://example.co.kr/bbs/board.php?bo_table=free', name: '예제커뮤', enabled: true }
const insta: Target = { id: 'i1', kind: 'instagram', inputUrl: '', username: 'brand', name: '@brand', enabled: true }

const NOW = new Date(2026, 11, 16, 12, 0).getTime()
const HOUR = 3_600_000
const DAY = 24 * HOUR
const SINCE = NOW - 3 * DAY
const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (ms: number) => {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 가짜 사이트들. 최신 글이 먼저. at 을 안 주면 1시간 전 글 */
function fakeNet() {
  const cafePosts: { articleId: number; subject: string; writerNickname: string; at: number }[] = []
  const boardPosts: { id: number; title: string; at?: number }[] = []
  const igPosts: { code: string; caption: string; t: number }[] = []
  const calls: string[] = []
  let pageError: Error | null = null
  const BOARD_PER_PAGE = 10
  const net: Net = {
    async naverJson(url) {
      calls.push(url)
      const page = Number(new URL(url).searchParams.get('search.page'))
      const slice = cafePosts.slice((page - 1) * PER_PAGE, page * PER_PAGE)
      return {
        message: {
          status: '200',
          result: {
            cafeName: '테스트카페',
            hasNext: cafePosts.length > page * PER_PAGE,
            articleList: slice.map(({ at, ...p }) => ({ ...p, menuName: '자유', writeDateTimestamp: at })),
          },
        },
      }
    },
    async page(url) {
      calls.push(url)
      if (pageError) throw pageError
      const page = Number(new URL(url).searchParams.get('page') ?? 1)
      const slice = boardPosts.slice((page - 1) * BOARD_PER_PAGE, page * BOARD_PER_PAGE)
      const pager = boardPosts.some((p) => p.at) ? '<div><a href="?bo_table=free&page=2">2</a><a href="?bo_table=free&page=3">3</a></div>' : ''
      return `<ul>${slice.map((p) => `<li><a href="/bbs/board.php?bo_table=free&wr_id=${p.id}">${p.title}</a> <span>${p.at ? fmt(p.at) : ''}</span></li>`).join('')}</ul>${pager}`
    },
    async instagramJson(url) {
      calls.push(url)
      const node = (p: (typeof igPosts)[number]) => ({ shortcode: p.code, taken_at_timestamp: p.t, product_type: 'clips', edge_media_to_caption: { edges: [{ node: { text: p.caption } }] } })
      if (url.includes('/feed/user/')) {
        const from = Number(new URL(url).searchParams.get('max_id') ?? 0)
        const slice = igPosts.slice(from, from + 12)
        return {
          items: slice.map((p) => ({ code: p.code, taken_at: p.t, product_type: 'clips', caption: { text: p.caption } })),
          more_available: igPosts.length > from + 12,
          next_max_id: String(from + 12),
        }
      }
      return {
        data: {
          user: {
            id: '42',
            edge_owner_to_timeline_media: { edges: igPosts.slice(0, 12).map((p) => ({ node: node(p) })), page_info: { has_next_page: igPosts.length > 12 } },
          },
        },
      }
    },
  }
  return {
    net,
    calls,
    addCafe: (subject: string, writer = 'w', at = NOW - HOUR) => cafePosts.unshift({ articleId: cafePosts.length + 1, subject, writerNickname: writer, at }),
    addBoard: (title: string, at?: number) => boardPosts.unshift({ id: 1000 + boardPosts.length, title, at }),
    addIg: (caption: string, at = NOW - HOUR) => igPosts.unshift({ code: `C${igPosts.length}`, caption, t: Math.floor(at / 1000) }),
    failPage: (e: Error | null) => (pageError = e),
  }
}

function setup(targets: Target[], keywords: string[] = ['체험단']) {
  const store = new Store(join(mkdtempSync(join(tmpdir(), 'km-')), 'data.json'))
  store.setSettings({ targets, keywords, matchWriter: true, sinceAt: SINCE })
  const fake = fakeNet()
  const monitor = new Monitor({ net: fake.net, store, sleep: async () => {}, now: () => NOW })
  return { store, fake, monitor }
}

describe('Monitor · 네이버 카페', () => {
  it('finds matching posts since the start date on the first check', async () => {
    const { fake, monitor, store } = setup([cafe])
    fake.addCafe('아주 예전 체험단 글', 'w', NOW - 10 * DAY)
    fake.addCafe('그제 체험단 후기', 'w', NOW - 2 * DAY)
    fake.addCafe('상관없는 글')
    const hits = await monitor.checkNow()
    expect(hits.map((h) => h.subject)).toEqual(['그제 체험단 후기'])
    expect(store.getCursor('77:0')).toBe(3)
    expect(await monitor.checkNow()).toEqual([]) // 같은 글은 다시 알리지 않는다
  })

  it('then announces new posts that match, with link', async () => {
    const { fake, monitor } = setup([cafe])
    fake.addCafe('예전 글')
    await monitor.checkNow()
    fake.addCafe('스파클 체험단 후기')
    fake.addCafe('상관없는 글')
    fake.addCafe('그냥 글', '체험단장')
    const hits = await monitor.checkNow()
    expect(hits.map((h) => h.subject).sort()).toEqual(['그냥 글', '스파클 체험단 후기'])
    expect(hits[0]).toMatchObject({ kind: 'naver', source: '테스트카페' })
    expect(hits[0].link).toMatch(/^https:\/\/cafe\.naver\.com\/abc\/\d+$/)
  })

  it('pages back until the start date and no further', async () => {
    const { fake, monitor } = setup([cafe], [])
    for (let i = 0; i < 100; i++) fake.addCafe(`옛 글 ${i}`, 'w', NOW - 5 * DAY)
    for (let i = 0; i < 120; i++) fake.addCafe(`글 ${i}`, 'w', NOW - 2 * DAY + i * 1000)
    expect(await monitor.checkNow()).toHaveLength(120)
    expect(fake.calls.filter((u) => u.includes('search.page=3'))).toHaveLength(1)
    expect(fake.calls.filter((u) => u.includes('search.page=4'))).toHaveLength(0)
  })

  it('reads back several pages on a busy cafe between checks', async () => {
    const { fake, monitor } = setup([cafe], [])
    fake.addCafe('기준')
    await monitor.checkNow()
    for (let i = 0; i < 120; i++) fake.addCafe(`글 ${i}`)
    expect(await monitor.checkNow()).toHaveLength(120)
  })

  it('looks again further back when the start date moves earlier', async () => {
    const { fake, monitor, store } = setup([cafe])
    fake.addCafe('5일 전 체험단 글', 'w', NOW - 5 * DAY)
    fake.addCafe('오늘 체험단 글')
    expect((await monitor.checkNow()).map((h) => h.subject)).toEqual(['오늘 체험단 글'])
    store.setSettings({ sinceAt: NOW - 7 * DAY })
    expect((await monitor.checkNow()).map((h) => h.subject)).toEqual(['5일 전 체험단 글'])
  })

  it('records an error per target and keeps going', async () => {
    const store = new Store(join(mkdtempSync(join(tmpdir(), 'km-')), 'data.json'))
    store.setSettings({ targets: [cafe] })
    const fake = fakeNet()
    fake.net.naverJson = async () => ({ message: { status: '500', error: { code: '0004', msg: '카페 멤버만 볼 수 있습니다.' } } })
    const monitor = new Monitor({ store, net: fake.net, sleep: async () => {} })
    await monitor.checkNow()
    expect(monitor.state.status.c1).toMatchObject({ state: 'error', needLogin: true, message: '카페 멤버만 볼 수 있습니다.' })
  })
})

describe('Monitor · 커뮤니티 게시판', () => {
  it('finds new matching posts on a board', async () => {
    const { fake, monitor } = setup([board])
    for (let i = 0; i < 6; i++) fake.addBoard(`옛날 글 ${i}`)
    expect(await monitor.checkNow()).toEqual([])
    fake.addBoard('스파클 체험단 모집 후기')
    fake.addBoard('점심 뭐 먹지')
    const hits = await monitor.checkNow()
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ kind: 'board', source: '예제커뮤', subject: '스파클 체험단 모집 후기', link: 'https://example.co.kr/bbs/board.php?bo_table=free&wr_id=1006' })
  })

  it('turns pages back to the start date when the list shows dates', async () => {
    const { fake, monitor } = setup([board])
    for (let i = 0; i < 10; i++) fake.addBoard(`옛날 체험단 ${i}`, NOW - 6 * DAY + i * HOUR)
    fake.addBoard('이틀 전 체험단 후기', NOW - 2 * DAY)
    for (let i = 0; i < 14; i++) fake.addBoard(`잡담 ${i}`, NOW - DAY + i * HOUR)
    const hits = await monitor.checkNow()
    expect(hits.map((h) => h.subject)).toEqual(['이틀 전 체험단 후기'])
    expect(hits[0].writtenAt).toBe(NOW - 2 * DAY)
    expect(fake.calls.some((u) => u.includes('page=3'))).toBe(true)
  })

  it('marks a bot check so the user can pass it once', async () => {
    const { fake, monitor } = setup([board])
    fake.failPage(new SourceError('보안 확인이 필요합니다', { needVerify: true }))
    await monitor.checkNow()
    expect(monitor.state.status.b1).toMatchObject({ state: 'error', needVerify: true })
  })
})

describe('Monitor · 인스타', () => {
  it('matches hashtags anywhere in the caption, reels included', async () => {
    const { fake, monitor } = setup([insta], ['#체험단'])
    fake.addIg('예전 게시물 #체험단', NOW - 9 * DAY)
    await monitor.checkNow()
    fake.addIg('오늘의 루틴\n\n#광고 #체험단 #스파클')
    fake.addIg('그냥 일상')
    const hits = await monitor.checkNow()
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ kind: 'instagram', source: '@brand', subject: '오늘의 루틴', menuName: '릴스', link: 'https://www.instagram.com/reel/C1/' })
  })

  it('reads older posts from the feed back to the start date', async () => {
    const { fake, monitor } = setup([insta], ['#체험단'])
    fake.addIg('이틀 전 #체험단', NOW - 2 * DAY)
    for (let i = 0; i < 20; i++) fake.addIg(`일상 ${i}`, NOW - DAY + i * 60_000)
    const hits = await monitor.checkNow()
    expect(hits.map((h) => h.subject)).toEqual(['이틀 전 #체험단'])
    expect(fake.calls.some((u) => u.includes('/feed/user/42/'))).toBe(true)
  })
})

describe('Monitor · 공통', () => {
  it('in manual mode checks only when asked', async () => {
    const { fake, monitor, store } = setup([cafe], [])
    store.setSettings({ intervalMin: 0 })
    fake.addCafe('기준')
    monitor.start()
    await new Promise((r) => setTimeout(r, 10))
    expect(monitor.state.nextCheckAt).toBeUndefined()
    fake.addCafe('새 글')
    expect(await monitor.checkNow()).toHaveLength(1)
    expect(monitor.state.nextCheckAt).toBeUndefined()
    monitor.stop()
  })

  it('checks a single target on demand', async () => {
    const { fake, monitor } = setup([cafe, board], [])
    fake.addCafe('a')
    for (let i = 0; i < 6; i++) fake.addBoard(`b${i}`)
    await monitor.checkNow('b1')
    expect(monitor.state.status.b1).toMatchObject({ state: 'ok' })
    expect(monitor.state.status.c1).toBeUndefined()
  })

  it('keeps hits, read state and settings on disk', async () => {
    const { fake, monitor, store } = setup([cafe])
    fake.addCafe('a')
    await monitor.checkNow()
    fake.addCafe('체험단 b')
    const [h] = await monitor.checkNow()
    store.markRead([h.key])
    const again = new Store((store as unknown as { file: string }).file)
    expect(again.hits[0]).toMatchObject({ subject: '체험단 b', read: true })
    expect(again.settings.keywords).toEqual(['체험단'])
  })

  it('removes single hits, clears the list, and starts over from the start date', async () => {
    const { fake, monitor, store } = setup([cafe])
    fake.addCafe('체험단 1')
    fake.addCafe('체험단 2')
    const hits = await monitor.checkNow()
    expect(hits).toHaveLength(2)
    store.removeHits([hits[0].key])
    expect(store.hits).toHaveLength(1)
    store.clearHits()
    expect(await monitor.checkNow()).toEqual([]) // 비운 글은 다시 뜨지 않는다
    store.resetCursors()
    expect(await monitor.checkNow()).toHaveLength(2) // 다시 찾기
  })

  it('moves data saved by the first version (naver only)', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'km-')), 'data.json')
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        settings: { cafes: [{ id: 'x', inputUrl: 'u', cafeId: 5, cafeUrl: 'old', cafeName: '옛카페', enabled: true }], keywords: ['k'] },
        hits: [{ key: '5:9', cafeId: 5, cafeName: '옛카페', articleId: 9, subject: 's', writer: '', menuName: '', writtenAt: 1, foundAt: 1, link: 'l', matched: [], read: false }],
        cursors: { '5:0': 9 },
      }),
    )
    const s = new Store(file)
    expect(s.settings.targets).toEqual([{ id: 'x', kind: 'naver', inputUrl: 'u', cafeId: 5, cafeUrl: 'old', name: '옛카페', enabled: true }])
    expect(s.hits[0]).toMatchObject({ kind: 'naver', source: '옛카페', key: 'naver:5:9' })
    expect(s.getCursor('5:0')).toBe(9)
  })
})
