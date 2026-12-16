import { describe, expect, it } from 'vitest'
import { classifyLink, communityName, parseInstagram, registrableDomain } from '@shared/sites'
import { captionTitle, igFeedUrl, parseIgFeed, parseIgProfile } from '@shared/instagram'

describe('classifyLink', () => {
  it.each([
    ['https://cafe.naver.com/joonggonara', 'naver'],
    ['joonggonara', 'naver'],
    ['https://naver.me/abc', 'naver-short'],
    ['https://www.instagram.com/sparkle.official/', 'instagram'],
    ['@sparkle.official', 'instagram'],
    ['https://www.ppomppu.co.kr/zboard/zboard.php?id=freeboard', 'board'],
    ['www.dogdrip.net/dogdrip', 'board'],
  ])('%s → %s', (input, kind) => {
    expect(classifyLink(input)?.kind).toBe(kind)
  })
  it('rejects junk', () => {
    expect(classifyLink('')).toBeNull()
    expect(classifyLink('그냥 글자')).toBeNull()
  })
})

describe('instagram links', () => {
  it.each([
    ['https://www.instagram.com/Sparkle.Official/?hl=ko', 'sparkle.official'],
    ['instagram.com/abc_def', 'abc_def'],
    ['@abc', 'abc'],
  ])('%s', (input, user) => expect(parseInstagram(input)).toBe(user))
  it('does not take a post or reel link as an account', () => {
    expect(parseInstagram('https://www.instagram.com/p/C1abcDEF/')).toBeNull()
    expect(parseInstagram('https://www.instagram.com/reel/C1abcDEF/')).toBeNull()
  })
})

describe('community names (team list)', () => {
  it('knows the sites by domain', () => {
    expect(communityName('https://m.ppomppu.co.kr/new/bbs_list.php?id=freeboard')).toBe('뽐뿌')
    expect(communityName('https://mlbpark.donga.com/mp/b.php?b=bullpen')).toBe('엠엘비파크')
    expect(communityName('https://www.donga.com/news')).toBeUndefined()
    expect(communityName('https://talktalk.azoomma.com/entertain')).toBe('아줌마닷컴')
  })
  it('finds the registrable domain', () => {
    expect(registrableDomain('suda.momsdiary.co.kr')).toBe('momsdiary.co.kr')
    expect(registrableDomain('www.city.kr')).toBe('city.kr')
    expect(registrableDomain('web.humoruniv.com')).toBe('humoruniv.com')
  })
})

describe('instagram profile', () => {
  const body = {
    data: {
      user: {
        full_name: '스파클',
        is_private: false,
        edge_owner_to_timeline_media: {
          edges: [
            { node: { shortcode: 'AAA', taken_at_timestamp: 1700000000, product_type: 'feed', edge_media_to_caption: { edges: [{ node: { text: '#광고 #스파클\n스파클 앰플 2주 후기\n#체험단' } }] } } },
            { node: { shortcode: 'BBB', taken_at_timestamp: 1700000500, product_type: 'clips', edge_media_to_caption: { edges: [] } } },
          ],
        },
      },
    },
  }
  it('reads posts and reels, newest first', () => {
    const { posts } = parseIgProfile(body)
    expect(posts.map((p) => p.shortcode)).toEqual(['BBB', 'AAA'])
    expect(posts[0]).toMatchObject({ isReel: true, link: 'https://www.instagram.com/reel/BBB/', takenAt: 1700000500000 })
    expect(posts[1].caption).toContain('#체험단')
  })
  it('titles a post by its first line that is not only hashtags', () => {
    expect(captionTitle('#광고 #스파클\n스파클 앰플 2주 후기\n#체험단')).toBe('스파클 앰플 2주 후기')
    expect(captionTitle('')).toBe('(캡션 없음)')
  })
  it('asks for login when instagram says so', () => {
    expect(() => parseIgProfile({ require_login: true })).toThrow('로그인')
  })
})

describe('instagram feed (older posts)', () => {
  it('reads items and the next page id', () => {
    const { posts, nextMaxId } = parseIgFeed({
      items: [
        { code: 'R1', taken_at: 1765000000, product_type: 'clips', caption: { text: '릴스 #체험단' } },
        { code: 'P1', taken_at: 1764000000, product_type: 'feed', caption: null },
      ],
      more_available: true,
      next_max_id: '3333_44',
    })
    expect(posts.map((p) => [p.shortcode, p.isReel, p.takenAt])).toEqual([
      ['R1', true, 1765000000000],
      ['P1', false, 1764000000000],
    ])
    expect(posts[1].link).toBe('https://www.instagram.com/p/P1/')
    expect(nextMaxId).toBe('3333_44')
    expect(parseIgFeed({ items: [], more_available: false }).nextMaxId).toBeUndefined()
  })
  it('builds the feed url', () => {
    expect(igFeedUrl('123')).toBe('https://www.instagram.com/api/v1/feed/user/123/?count=12')
    expect(igFeedUrl('123', 'a_b')).toBe('https://www.instagram.com/api/v1/feed/user/123/?count=12&max_id=a_b')
  })
  it('asks for login when the feed says so', () => {
    expect(() => parseIgFeed({ require_login: true })).toThrow('로그인')
  })
})
