// 네이버 카페 링크 해석, API 응답 파싱, 키워드 매칭. 네트워크 없이 테스트할 수 있게 순수 함수만 둔다.

export const API = {
  gateByUrl: (cafeUrl: string) =>
    `https://apis.naver.com/cafe-web/cafe2/CafeGateInfo.json?cluburl=${encodeURIComponent(cafeUrl)}`,
  gateById: (cafeId: number) => `https://apis.naver.com/cafe-web/cafe2/CafeGateInfo.json?cafeId=${cafeId}`,
  menus: (cafeId: number) => `https://apis.naver.com/cafe-web/cafe2/SideMenuList?cafeId=${cafeId}`,
  articles: (cafeId: number, page: number, perPage: number, menuId?: number) =>
    'https://apis.naver.com/cafe-web/cafe2/ArticleListV2dot1.json' +
    `?search.clubid=${cafeId}&search.queryType=lastArticle` +
    (menuId ? `&search.menuid=${menuId}` : '') +
    `&search.page=${page}&search.perPage=${perPage}`,
}

export interface ParsedLink {
  cafeUrl?: string
  cafeId?: number
  menuId?: number
}

/** cafe.naver.com 뒤에 오지만 카페 주소가 아닌 경로. */
const RESERVED = new Set(['ca-fe', 'f-e', 'cafes', 'articlelist.nhn', 'articleread.nhn', 'mycafe', 'section', 'search', 'home'])

const num = (v: string | null | undefined) => {
  if (!v) return undefined
  const n = Number(v)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/**
 * 사용자가 붙여 넣은 카페 링크에서 카페 주소 / 카페 id / 게시판 id 를 뽑는다.
 * 지원: cafe.naver.com/{주소}, /{주소}/{글번호}, ?iframe_url=..., /f-e/cafes/{id}/menus/{id},
 * /ca-fe/cafes/{id}/articles/{id}, m.cafe.naver.com/ca-fe/web/cafes/{id}/menus/{id}, ArticleList.nhn?search.clubid=,
 * 그리고 주소만 (joonggonara).
 */
export function parseCafeLink(input: string): ParsedLink | null {
  const raw = input.trim()
  if (!raw) return null
  if (/^[a-z0-9_-]{2,}$/i.test(raw) && !/^\d+$/.test(raw)) return { cafeUrl: raw.toLowerCase() }

  let url: URL
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
  } catch {
    return null
  }
  if (!/(^|\.)cafe\.naver\.com$/i.test(url.hostname)) return null

  const out: ParsedLink = {}

  // iframe_url / iframe_url_utf8 안에 진짜 주소가 들어 있는 옛 형식
  for (const key of ['iframe_url', 'iframe_url_utf8']) {
    const inner = url.searchParams.get(key)
    if (inner) {
      const innerUrl = new URL(decodeURIComponent(inner), 'https://cafe.naver.com')
      out.cafeId ??= num(innerUrl.searchParams.get('search.clubid') ?? innerUrl.searchParams.get('clubid'))
      out.menuId ??= num(innerUrl.searchParams.get('search.menuid') ?? innerUrl.searchParams.get('menuid'))
    }
  }
  out.cafeId ??= num(url.searchParams.get('search.clubid') ?? url.searchParams.get('clubid'))
  out.menuId ??= num(url.searchParams.get('search.menuid') ?? url.searchParams.get('menuid'))

  const parts = url.pathname.split('/').filter(Boolean)
  const cafesAt = parts.indexOf('cafes')
  if (cafesAt >= 0) {
    out.cafeId ??= num(parts[cafesAt + 1])
    if (parts[cafesAt + 2] === 'menus') out.menuId ??= num(parts[cafesAt + 3])
  } else if (parts[0] && !RESERVED.has(parts[0].toLowerCase())) {
    out.cafeUrl = parts[0].toLowerCase()
  }

  if (out.cafeId === undefined && out.cafeUrl === undefined) return null
  return out
}

export interface ApiEnvelope<T> {
  message?: { status?: string; error?: { code?: string; msg?: string }; result?: T }
}

export class NaverApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly needLogin: boolean,
  ) {
    super(message)
  }
}

/** 응답이 실패면 NaverApiError 를 던지고, 성공이면 result 를 돌려준다. */
export function unwrap<T>(body: ApiEnvelope<T>): T {
  const m = body?.message
  if (m && m.status === '200' && m.result !== undefined) return m.result
  const msg = m?.error?.msg || '네이버 응답을 읽지 못했습니다'
  const code = m?.error?.code || ''
  const needLogin = /로그인|멤버|회원|가입|권한/.test(msg)
  throw new NaverApiError(msg, code, needLogin)
}

export interface CafeInfo {
  cafeId: number
  cafeUrl: string
  cafeName: string
}

export function parseGate(body: unknown): CafeInfo {
  const r = unwrap(body as ApiEnvelope<{ cafeInfoView?: { cafeId: number; cafeUrl: string; cafeName: string } }>)
  const v = r.cafeInfoView
  if (!v?.cafeId) throw new NaverApiError('카페 정보를 찾지 못했습니다', '', false)
  return { cafeId: v.cafeId, cafeUrl: v.cafeUrl, cafeName: v.cafeName }
}

export function parseMenus(body: unknown): { menuId: number; menuName: string }[] {
  const r = unwrap(body as ApiEnvelope<{ menus?: { menuId?: number; menuName?: string; menuType?: string }[] }>)
  // 글이 올라오는 메뉴만: 게시판(B)과 메모형(M). 폴더(F)·링크(L)·구분선(S)은 뺀다.
  return (r.menus ?? [])
    .filter((m) => m.menuId && m.menuName && (m.menuType === 'B' || m.menuType === 'M'))
    .map((m) => ({ menuId: m.menuId!, menuName: decodeEntities(m.menuName!) }))
}

export interface Article {
  articleId: number
  subject: string
  writer: string
  menuName: string
  writtenAt: number
}

export function parseArticles(body: unknown): { cafeName: string; articles: Article[]; hasNext: boolean } {
  const r = unwrap(
    body as ApiEnvelope<{
      cafeName?: string
      hasNext?: boolean
      articleList?: {
        articleId: number
        subject?: string
        writerNickname?: string
        menuName?: string
        writeDateTimestamp?: number
        blindArticle?: boolean
      }[]
    }>,
  )
  const articles = (r.articleList ?? [])
    .filter((a) => typeof a.articleId === 'number')
    .map((a) => ({
      articleId: a.articleId,
      subject: decodeEntities(a.subject ?? ''),
      writer: a.writerNickname ?? '',
      menuName: a.menuName ?? '',
      writtenAt: a.writeDateTimestamp ?? 0,
    }))
  return { cafeName: r.cafeName ?? '', articles, hasNext: !!r.hasNext }
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' }
export function decodeEntities(s: string): string {
  return s
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_, e: string) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
}

export function articleLink(cafe: { cafeId: number; cafeUrl?: string }, articleId: number): string {
  return cafe.cafeUrl
    ? `https://cafe.naver.com/${cafe.cafeUrl}/${articleId}`
    : `https://cafe.naver.com/ca-fe/cafes/${cafe.cafeId}/articles/${articleId}`
}

/** 비교용: 소문자, 공백 제거 ("체험 단" 과 "체험단" 을 같게 본다). */
export const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, '')

/** 키워드 정리: 앞뒤 공백 제거, 빈 값·중복 제거. */
export function cleanKeywords(list: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const k of list) {
    const t = k.trim()
    if (!t || seen.has(normalize(t))) continue
    seen.add(normalize(t))
    out.push(t)
  }
  return out
}

/**
 * 글이 키워드에 걸리는지. 키워드가 없으면 모든 글이 걸린다(빈 배열 반환, null 아님).
 * 걸리지 않으면 null.
 */
export function matchArticle(a: Pick<Article, 'subject' | 'writer'>, keywords: string[], matchWriter: boolean): string[] | null {
  if (keywords.length === 0) return []
  const subject = normalize(a.subject)
  const writer = normalize(a.writer)
  const hit = keywords.filter((k) => {
    const n = normalize(k)
    return n && (subject.includes(n) || (matchWriter && writer.includes(n)))
  })
  return hit.length ? hit : null
}
