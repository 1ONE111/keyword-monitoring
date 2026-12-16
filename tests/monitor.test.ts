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

/** 글 번호 1..n 이 있는 가짜 사이트들. 최신 글이 먼저. */
function fakeNet() {
  const cafePosts: { articleId: number; subject: string; writerNickname: string }[] = []
  const boardPosts: { id: number; title: string }[] = []
  const igPosts: { code: string; caption: string; t: number }[] = []
  const calls: string[] = []
  let pageError: Error | null = null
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
            articleList: slice.map((p) => ({ ...p, menuName: '자유', writeDateTimestamp: 1000 + p.articleId })),
          },
        },
      }
    },
    async page() {
      if (pageError) throw pageError
      return `<ul>${boardPosts.map((p) => `<li><a href="/bbs/board.php?bo_table=free&wr_id=${p.id}">${p.title}</a></li>`).join('')}</ul>`
    },
    async instagramJson() {
      return {
        data: {
          user: {
            edge_owner_to_timeline_media: {
              edges: igPosts.map((p) => ({ node: { shortcode: p.code, taken_at_timestamp: p.t, product_type: 'clips', edge_media_to_caption: { edges: [{ node: { text: p.caption } }] } } })),
            },
          },
        },
      }
    },
  }
  return {
    net,
    calls,
    addCafe: (subject: string, writer = 'w') => cafePosts.unshift({ articleId: cafePosts.length + 1, subject, writerNickname: writer }),
    addBoard: (title: string) => boardPosts.unshift({ id: 1000 + boardPosts.length, title }),
    addIg: (caption: string) => igPosts.unshift({ code: `C${igPosts.length}`, caption, t: 1_700_000_000 + igPosts.length * 60 }),
    failPage: (e: Error | null) => (pageError = e),
  }
}

function setup(targets: Target[], keywords: string[] = ['체험단']) {
  const store = new Store(join(mkdtempSync(join(tmpdir(), 'km-')), 'data.json'))
  store.setSettings({ targets, keywords, matchWriter: true })
  const fake = fakeNet()
  const monitor = new Monitor({ net: fake.net, store, sleep: async () => {} })
  return { store, fake, monitor }
}

describe('Monitor · 네이버 카페', () => {
  it('does not announce what was already there', async () => {
    const { fake, monitor, store } = setup([cafe])
    fake.addCafe('예전 체험단 글')
    expect(await monitor.checkNow()).toEqual([])
    expect(store.getCursor('77:0')).toBe(1)
  })

  it('announces new posts that match, with link', async () => {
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
    expect(await monitor.checkNow()).toEqual([]) // 같은 글은 다시 알리지 않는다
  })

  it('reads back several pages on a busy cafe', async () => {
    const { fake, monitor } = setup([cafe], [])
    fake.addCafe('기준')
    await monitor.checkNow()
    for (let i = 0; i < 120; i++) fake.addCafe(`글 ${i}`)
    expect(await monitor.checkNow()).toHaveLength(120)
    expect(fake.calls.filter((u) => u.includes('search.page=3'))).toHaveLength(1)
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
    fake.addIg('예전 게시물 #체험단')
    await monitor.checkNow()
    fake.addIg('오늘의 루틴\n\n#광고 #체험단 #스파클')
    fake.addIg('그냥 일상')
    const hits = await monitor.checkNow()
    expect(hits).toHaveLength(1)
    expect(hits[0]).toMatchObject({ kind: 'instagram', source: '@brand', subject: '오늘의 루틴', menuName: '릴스', link: 'https://www.instagram.com/reel/C1/' })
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
