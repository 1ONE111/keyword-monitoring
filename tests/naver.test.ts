import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  API,
  NaverApiError,
  articleLink,
  cleanKeywords,
  matchArticle,
  parseArticles,
  parseCafeLink,
  parseGate,
  parseMenus,
} from '@shared/naver'

const fixture = (name: string) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'))

describe('parseCafeLink', () => {
  it.each([
    ['https://cafe.naver.com/joonggonara', { cafeUrl: 'joonggonara' }],
    ['cafe.naver.com/JoongGoNara', { cafeUrl: 'joonggonara' }],
    ['joonggonara', { cafeUrl: 'joonggonara' }],
    ['https://cafe.naver.com/joonggonara/1139658454', { cafeUrl: 'joonggonara' }],
    ['https://m.cafe.naver.com/joonggonara', { cafeUrl: 'joonggonara' }],
    // 숫자로만 된 카페 주소도 있다 (아이러브맘). 카페 id 가 아니라 주소로 본다
    ['https://cafe.naver.com/15668981', { cafeUrl: '15668981' }],
    ['https://cafe.naver.com/f-e/cafes/10050146/menus/2630', { cafeId: 10050146, menuId: 2630 }],
    ['https://cafe.naver.com/f-e/cafes/10050146/menus/0', { cafeId: 10050146 }],
    ['https://cafe.naver.com/ca-fe/cafes/10050146/articles/1139658454', { cafeId: 10050146 }],
    ['https://m.cafe.naver.com/ca-fe/web/cafes/10050146/menus/2630', { cafeId: 10050146, menuId: 2630 }],
    [
      'https://cafe.naver.com/joonggonara?iframe_url=/ArticleList.nhn%3Fsearch.clubid=10050146%26search.menuid=2630%26search.boardtype=L',
      { cafeUrl: 'joonggonara', cafeId: 10050146, menuId: 2630 },
    ],
    ['https://cafe.naver.com/ArticleList.nhn?search.clubid=10050146&search.menuid=2630', { cafeId: 10050146, menuId: 2630 }],
  ])('%s', (input, expected) => {
    expect(parseCafeLink(input)).toEqual(expected)
  })

  it.each(['', 'https://blog.naver.com/abc', 'https://cafe.naver.com/', 'not a url !!', '12345'])('rejects %j', (input) => {
    expect(parseCafeLink(input)).toBeNull()
  })
})

describe('API responses (real samples)', () => {
  it('reads cafe info', () => {
    expect(parseGate(fixture('gate.json'))).toEqual({ cafeId: 10050146, cafeUrl: 'joonggonara', cafeName: '중고나라' })
  })

  it('reads only boards that hold posts, with entities decoded', () => {
    const menus = parseMenus(fixture('menus.json'))
    expect(menus.map((m) => m.menuName)).toEqual(['중고나라 무료나눔', '믿고 보는 후기&추천', '자유 주제 커뮤니티'])
  })

  it('reads the latest posts', () => {
    const { cafeName, articles, hasNext } = parseArticles(fixture('articles.json'))
    expect(cafeName).toBe('중고나라')
    expect(hasNext).toBe(true)
    expect(articles).toHaveLength(5)
    expect(articles[1]).toEqual({
      articleId: 1139658453,
      subject: '히타치 S-4300 주사전자현미경',
      writer: '우리사랑5959',
      menuName: '측정공구',
      writtenAt: expect.any(Number),
    })
  })

  it('turns an error envelope into NaverApiError', () => {
    const body = { message: { status: '500', error: { code: '0010', msg: '존재하지 않는 카페입니다.' } } }
    expect(() => parseGate(body)).toThrow(NaverApiError)
    const login = { message: { status: '500', error: { code: '0004', msg: '카페 멤버만 볼 수 있습니다.' } } }
    try {
      parseArticles(login)
    } catch (e) {
      expect((e as NaverApiError).needLogin).toBe(true)
    }
  })
})

describe('urls', () => {
  it('builds the list url with and without a board', () => {
    expect(API.articles(1, 2, 50)).toBe(
      'https://apis.naver.com/cafe-web/cafe2/ArticleListV2dot1.json?search.clubid=1&search.queryType=lastArticle&search.page=2&search.perPage=50',
    )
    expect(API.articles(1, 1, 50, 7)).toContain('&search.menuid=7&')
  })
  it('links to a post', () => {
    expect(articleLink({ cafeId: 1, cafeUrl: 'abc' }, 9)).toBe('https://cafe.naver.com/abc/9')
    expect(articleLink({ cafeId: 1 }, 9)).toBe('https://cafe.naver.com/ca-fe/cafes/1/articles/9')
  })
})

describe('keywords', () => {
  it('ignores case and spaces', () => {
    expect(matchArticle({ subject: '[체험 단] 후기 남겨요', writer: '' }, ['체험단'], false)).toEqual(['체험단'])
    expect(matchArticle({ subject: 'GALAXY S26 판매', writer: '' }, ['galaxy'], false)).toEqual(['galaxy'])
  })
  it('checks the writer only when asked', () => {
    const a = { subject: '오늘 다녀온 카페', writer: '뷰티하늘' }
    expect(matchArticle(a, ['뷰티하늘'], false)).toBeNull()
    expect(matchArticle(a, ['뷰티하늘'], true)).toEqual(['뷰티하늘'])
  })
  it('matches every post when there is no keyword', () => {
    expect(matchArticle({ subject: 'x', writer: 'y' }, [], true)).toEqual([])
  })
  it('lists every keyword that matched', () => {
    expect(matchArticle({ subject: '스파클 체험단 후기', writer: '' }, ['스파클', '후기', '없음'], false)).toEqual(['스파클', '후기'])
  })
  it('cleans the keyword list', () => {
    expect(cleanKeywords([' 체험단 ', '', '체험 단', '후기'])).toEqual(['체험단', '후기'])
  })
})
