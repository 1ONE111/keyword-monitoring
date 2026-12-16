import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanTitle, decodeHtml, extractPosts, isChallenge } from '@shared/board'

const index = JSON.parse(readFileSync(new URL('./fixtures/boards/index.json', import.meta.url), 'utf8')) as Record<string, { url: string; contentType: string }>
const load = (k: string) => decodeHtml(readFileSync(new URL(`./fixtures/boards/${k}.html`, import.meta.url)), index[k].contentType)

// 2026-12 에 받은 실제 게시판 목록. 사이트별 파서 없이 같은 규칙 하나로 읽는다.
const expected: Record<string, { min: number; link: RegExp }> = {
  ygosu: { min: 20, link: /^https:\/\/ygosu\.com\/board\/yeobgi\/\d+$/ },
  dogdrip: { min: 15, link: /^https:\/\/www\.dogdrip\.net\/\d+$/ },
  humoruniv: { min: 15, link: /^https:\/\/web\.humoruniv\.com\/board\/humor\/read\.html\?table=pds&number=\d+$/ },
  slrclub: { min: 20, link: /^https:\/\/www\.slrclub\.com\/bbs\/vx2\.php\?id=free&no=\d+$/ },
  bobaedream: { min: 20, link: /^https:\/\/www\.bobaedream\.co\.kr\/view\?code=freeb&No=\d+/ },
  inven: { min: 30, link: /^https:\/\/www\.inven\.co\.kr\/board\/webzine\/2097\/\d+$/ },
  gasengi: { min: 20, link: /^https:\/\/www\.gasengi\.com\/main\/board\.php\?bo_table=commu08&wr_id=\d+$/ },
  instiz: { min: 20, link: /^https:\/\/www\.instiz\.net\/\w+\/\d+/ },
}

describe('extractPosts (real boards)', () => {
  it.each(Object.keys(expected))('%s', (k) => {
    const posts = extractPosts(load(k), index[k].url)
    expect(posts.length).toBeGreaterThanOrEqual(expected[k].min)
    for (const p of posts) {
      expect(p.link).toMatch(expected[k].link)
      expect(p.title.length).toBeGreaterThanOrEqual(2)
      expect(p.link).toContain(String(p.id))
    }
    // 최신 글(큰 번호)이 먼저, 같은 글은 한 번만
    const ids = posts.map((p) => p.id)
    expect([...ids].sort((a, b) => b - a)).toEqual(ids)
    expect(new Set(ids).size).toBe(ids.length)
    // 한글 제목이 깨지지 않았다
    expect(posts.some((p) => /[가-힣]/.test(p.title))).toBe(true)
  })
})

describe('extractPosts (rules)', () => {
  const page = (rows: string) => `<html><body><nav><a href="/login">로그인</a><a href="/board/free?page=2">2</a></nav><ul>${rows}</ul></body></html>`
  const rows = (ids: number[], tpl: (id: number) => string) => ids.map((id) => `<li>${tpl(id)}</li>`).join('')

  it('picks the biggest group of same-shaped links and uses the longest text as the title', () => {
    const html = page(
      rows([101, 102, 103, 104, 105], (id) => `<a href="/bbs/board.php?bo_table=free&wr_id=${id}"><img></a><a href="/bbs/board.php?bo_table=free&wr_id=${id}">자유글 ${id} 제목</a> <a href="/bbs/board.php?bo_table=free&wr_id=${id}#c">[3]</a>`) +
        rows([9001, 9002], (id) => `<a href="/bbs/board.php?bo_table=notice&wr_id=${id}">공지 ${id}</a>`),
    )
    const posts = extractPosts(html, 'https://example.co.kr/bbs/board.php?bo_table=free')
    expect(posts.map((p) => p.id)).toEqual([105, 104, 103, 102, 101])
    expect(posts[0]).toEqual({ id: 105, title: '자유글 105 제목', link: 'https://example.co.kr/bbs/board.php?bo_table=free&wr_id=105' })
  })

  it('ignores other sites, scripts and assets', () => {
    const html = page(rows([1001, 1002, 1003, 1004, 1005], (id) => `<a href="https://ad.other.com/click/${id}">광고 ${id}</a><a href="/img/${id}.png">그림</a>`))
    expect(extractPosts(html, 'https://example.com/board')).toEqual([])
  })

  it('returns nothing when the list is drawn by script', () => {
    expect(extractPosts('<html><body><div id="app"></div></body></html>', 'https://example.com/')).toEqual([])
  })

  it('cleans comment counts off titles', () => {
    expect(cleanTitle('  오늘 점심   [12] ')).toBe('오늘 점심')
    expect(cleanTitle('질문 있어요 (3)')).toBe('질문 있어요')
    expect(cleanTitle('2026년 계획')).toBe('2026년 계획')
  })
})

describe('decodeHtml', () => {
  it('reads EUC-KR pages by header or meta', () => {
    const euckr = new Uint8Array([0xc7, 0xd1, 0xb1, 0xdb]) // "한글"
    expect(decodeHtml(euckr, 'text/html; charset=euc-kr')).toBe('한글')
    const withMeta = new Uint8Array([...new TextEncoder().encode('<meta charset="euc-kr">'), ...euckr])
    expect(decodeHtml(withMeta)).toContain('한글')
  })
})

describe('isChallenge', () => {
  it('spots bot checks', () => {
    expect(isChallenge('<title>Just a moment...</title>')).toBe(true)
    expect(isChallenge('<title>접속 전에 보안 확인이 필요합니다</title>')).toBe(true)
    expect(isChallenge('<title>게시판</title>', 403)).toBe(true)
    expect(isChallenge('<title>게시판</title>', 200)).toBe(false)
  })
})
