// 감시 대상 종류별로 "최근 글 목록"을 읽는다. 새 글 판단·키워드 매칭은 monitor.ts 가 한다.

import { API, NaverApiError, articleLink, parseArticles } from '@shared/naver'
import { extractPosts, findPager } from '@shared/board'
import { IgError, captionTitle, igFeedUrl, igProfileUrl, parseIgFeed, parseIgProfile, type IgPost } from '@shared/instagram'
import type { Target } from '@shared/types'

export interface Post {
  /** 새 글 판단용 증가하는 번호 (글 번호, 인스타는 올린 시각) */
  num: number
  /** 같은 글 판단용 */
  postId: string
  subject: string
  writer: string
  menuName: string
  writtenAt: number
  link: string
  /** 키워드 검사할 본문 (인스타 캡션 전체). 없으면 제목만 */
  text?: string
}

/** 네트워크. 실제 앱에서는 index.ts 가 로그인 세션·브라우저 창으로 구현한다. */
export interface Net {
  naverJson(url: string): Promise<unknown>
  /** 글 목록 HTML. 막히면 브라우저 창으로 다시 읽고, 그래도 막히면 SourceError(needVerify) */
  page(url: string): Promise<string>
  instagramJson(url: string): Promise<unknown>
}

export class SourceError extends Error {
  constructor(
    message: string,
    readonly opts: { needLogin?: boolean; needVerify?: boolean } = {},
  ) {
    super(message)
  }
}

export const PER_PAGE = 50
/** 네이버 카페: 평소 확인 때 최대 몇 쪽까지 거슬러 볼지 (50 × 10 = 500글). 큰 카페(맘스홀릭 등)는 18분에 200글이 올라온다. */
export const MAX_PAGES = 10
/** 기간을 정해 지난 글을 찾을 때 최대 쪽 수. 네이버 50 × 200 = 1만 글 */
export const MAX_BACKFILL_PAGES = 200
/** 커뮤니티 지난 글: 최대 쪽 수 (사이트 부담을 줄이려고 적게) */
export const MAX_BOARD_PAGES = 30
/** 인스타 지난 게시물: 최대 쪽 수 (12개씩) */
export const MAX_IG_PAGES = 15

export interface ReadOptions {
  /** 마지막으로 본 번호. 없으면 처음 */
  cursor?: number
  /** 이 시각 이후 글을 모두 찾는다 (지난 글 찾기). 없으면 평소처럼 새 글만 */
  since?: number
  sleep: (ms: number) => Promise<void>
  /** 지난 글을 찾는 동안 몇 쪽째인지 */
  onPage?: (page: number) => void
}

export interface ReadResult {
  posts: Post[]
  /** 이번에 본 가장 큰 번호 (다음 확인의 기준점) */
  top: number
  /** 다 못 찾았을 때 알려 줄 말 */
  note?: string
}

export async function readTarget(t: Target, net: Net, opts: ReadOptions): Promise<ReadResult> {
  try {
    if (t.kind === 'naver') return await readNaver(t, net, opts)
    if (t.kind === 'board') return await readBoard(t, net, opts)
    return await readInstagram(t, net, opts)
  } catch (e) {
    if (e instanceof NaverApiError) throw new SourceError(e.message, { needLogin: e.needLogin })
    if (e instanceof IgError) throw new SourceError(e.message, { needLogin: e.needLogin })
    throw e
  }
}

const day = (ms: number) => {
  const d = new Date(ms)
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

async function readNaver(t: Target, net: Net, { cursor, since, sleep, onPage }: ReadOptions): Promise<ReadResult> {
  const posts: Post[] = []
  let top = cursor ?? 0
  const backfill = since !== undefined
  const maxPages = backfill ? MAX_BACKFILL_PAGES : MAX_PAGES
  let note: string | undefined
  for (let page = 1; page <= maxPages; page++) {
    if (backfill && page > 1) onPage?.(page)
    const { articles, hasNext } = parseArticles(await net.naverJson(API.articles(t.cafeId!, page, PER_PAGE, t.menuId)))
    for (const a of articles) {
      top = Math.max(top, a.articleId)
      posts.push({
        num: a.articleId,
        postId: `${t.cafeId}:${a.articleId}`,
        subject: a.subject,
        writer: a.writer,
        menuName: a.menuName,
        writtenAt: a.writtenAt,
        link: articleLink({ cafeId: t.cafeId!, cafeUrl: t.cafeUrl }, a.articleId),
      })
    }
    if (!hasNext || !articles.length) break
    if (backfill) {
      // 이 쪽 마지막 글이 기간보다 앞이면 다 찾았다
      const oldest = articles[articles.length - 1].writtenAt
      if (oldest && oldest < since) break
      if (page === maxPages) note = `글이 많아 최근 ${(maxPages * PER_PAGE).toLocaleString()}개(${day(oldest)}까지)만 찾았습니다`
    } else {
      if (cursor === undefined) break
      // 이 쪽이 전부 새 글이면 더 앞쪽에도 새 글이 있을 수 있다
      if (articles.some((a) => a.articleId <= cursor)) break
    }
    if (page < maxPages) await sleep(backfill ? 300 : 400)
  }
  return { posts, top, note }
}

function boardPosts(t: Target, html: string, url: string): Post[] {
  const host = new URL(t.url!).hostname
  return extractPosts(html, url).map((p) => ({
    num: p.id,
    postId: `${host}:${p.id}`,
    subject: p.title,
    writer: '',
    menuName: '',
    writtenAt: p.writtenAt,
    link: p.link,
  }))
}

async function readBoard(t: Target, net: Net, { since, sleep, onPage }: ReadOptions): Promise<ReadResult> {
  const html = await net.page(t.url!)
  const first = boardPosts(t, html, t.url!)
  if (!first.length) throw new SourceError('글 목록을 찾지 못했습니다. 게시판 목록 페이지 링크인지 확인해 주세요')
  const top = first.reduce((m, p) => Math.max(m, p.num), 0)
  if (since === undefined) return { posts: first, top }

  // 지난 글 찾기: 쪽 번호 링크로 다음 쪽을 넘기며 기간 앞의 글이 나올 때까지
  // 공지처럼 오래된 글이 위에 박혀 있는 곳이 많아, 쪽의 가운데 날짜로 판단한다
  const middle = (list: Post[]) => {
    const d = list.map((p) => p.writtenAt).filter(Boolean).sort((x, y) => x - y)
    return d.length ? d[Math.floor(d.length / 2)] : 0
  }
  if (!first.some((p) => p.writtenAt)) return { posts: first, top, note: '글 날짜를 읽지 못해 첫 쪽만 확인했습니다' }
  let reached = middle(first) < since
  const pager = findPager(html, t.url!)
  if (!pager) return { posts: first, top, note: reached ? undefined : '다음 쪽을 찾지 못해 첫 쪽만 확인했습니다' }
  const posts = [...first]
  const seen = new Set(first.map((p) => p.postId))
  let page = 2
  for (; !reached && page <= MAX_BOARD_PAGES; page++) {
    onPage?.(page)
    await sleep(1500)
    const url = pager(page)
    const got = boardPosts(t, await net.page(url), url).filter((p) => !seen.has(p.postId))
    if (!got.length) break
    for (const p of got) seen.add(p.postId)
    posts.push(...got)
    const mid = middle(got)
    if (!mid || mid < since) reached = true
  }
  const oldest = Math.min(...posts.filter((p) => p.writtenAt).map((p) => p.writtenAt))
  return { posts, top, note: reached ? undefined : `최근 ${MAX_BOARD_PAGES}쪽(${day(oldest)}까지)만 찾았습니다` }
}

function igPost(t: Target, p: IgPost): Post {
  return {
    num: p.takenAt,
    postId: `ig:${p.shortcode}`,
    subject: captionTitle(p.caption),
    writer: `@${t.username}`,
    menuName: p.isReel ? '릴스' : '게시물',
    writtenAt: p.takenAt,
    link: p.link,
    text: p.caption,
  }
}

async function readInstagram(t: Target, net: Net, { since, sleep, onPage }: ReadOptions): Promise<ReadResult> {
  const profile = parseIgProfile(await net.instagramJson(igProfileUrl(t.username!)))
  const posts = profile.posts.map((p) => igPost(t, p))
  const top = posts.reduce((m, p) => Math.max(m, p.num), 0)
  const oldestOf = (list: Post[]) => Math.min(...list.map((p) => p.writtenAt))
  if (since === undefined || !profile.hasMore || !profile.userId || !posts.length || oldestOf(posts) < since) return { posts, top }

  // 지난 게시물: 피드를 12개씩 넘긴다
  const seen = new Set(posts.map((p) => p.postId))
  let maxId: string | undefined
  try {
    for (let page = 1; page <= MAX_IG_PAGES; page++) {
      if (page > 1) onPage?.(page)
      await sleep(2000)
      const feed = parseIgFeed(await net.instagramJson(igFeedUrl(profile.userId, maxId)))
      const got = feed.posts.map((p) => igPost(t, p)).filter((p) => !seen.has(p.postId))
      for (const p of got) seen.add(p.postId)
      posts.push(...got)
      if (!feed.nextMaxId || (feed.posts.length && oldestOf(feed.posts.map((p) => igPost(t, p))) < since)) return { posts, top }
      maxId = feed.nextMaxId
    }
    return { posts, top, note: `최근 게시물 ${posts.length}개(${day(oldestOf(posts))}까지)만 찾았습니다` }
  } catch {
    return { posts, top, note: `인스타에서 예전 게시물을 더 읽지 못해 최근 ${posts.length}개만 확인했습니다` }
  }
}

/** 상태 키 · 확인 위치 키 */
export function cursorKey(t: Target): string {
  if (t.kind === 'naver') return `${t.cafeId}:${t.menuId ?? 0}`
  if (t.kind === 'board') return `b:${t.url}`
  return `ig:${t.username}`
}
