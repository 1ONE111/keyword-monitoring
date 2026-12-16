// 감시 대상 종류별로 "최근 글 목록"을 읽는다. 새 글 판단·키워드 매칭은 monitor.ts 가 한다.

import { API, NaverApiError, articleLink, parseArticles } from '@shared/naver'
import { extractPosts } from '@shared/board'
import { IgError, captionTitle, igProfileUrl, parseIgProfile } from '@shared/instagram'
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
/** 네이버 카페: 한 번 확인할 때 최대 몇 쪽까지 거슬러 볼지 (50 × 10 = 500글). 큰 카페(맘스홀릭 등)는 18분에 200글이 올라온다. */
export const MAX_PAGES = 10

export interface ReadResult {
  posts: Post[]
  /** 이번에 본 가장 큰 번호 (다음 확인의 기준점) */
  top: number
}

export async function readTarget(t: Target, net: Net, cursor: number | undefined, sleep: (ms: number) => Promise<void>): Promise<ReadResult> {
  try {
    if (t.kind === 'naver') return await readNaver(t, net, cursor, sleep)
    if (t.kind === 'board') return await readBoard(t, net)
    return await readInstagram(t, net)
  } catch (e) {
    if (e instanceof NaverApiError) throw new SourceError(e.message, { needLogin: e.needLogin })
    if (e instanceof IgError) throw new SourceError(e.message, { needLogin: e.needLogin })
    throw e
  }
}

async function readNaver(t: Target, net: Net, cursor: number | undefined, sleep: (ms: number) => Promise<void>): Promise<ReadResult> {
  const posts: Post[] = []
  let top = cursor ?? 0
  for (let page = 1; page <= MAX_PAGES; page++) {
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
    if (cursor === undefined) break // 처음: 기준점만
    // 이 쪽이 전부 새 글이면 더 앞쪽에도 새 글이 있을 수 있다
    if (articles.some((a) => a.articleId <= cursor) || !hasNext) break
    if (page < MAX_PAGES) await sleep(400)
  }
  return { posts, top }
}

async function readBoard(t: Target, net: Net): Promise<ReadResult> {
  const html = await net.page(t.url!)
  const found = extractPosts(html, t.url!)
  if (!found.length) throw new SourceError('글 목록을 찾지 못했습니다. 게시판 목록 페이지 링크인지 확인해 주세요')
  const host = new URL(t.url!).hostname
  return {
    top: found[0].id,
    posts: found.map((p) => ({
      num: p.id,
      postId: `${host}:${p.id}`,
      subject: p.title,
      writer: '',
      menuName: '',
      writtenAt: 0,
      link: p.link,
    })),
  }
}

async function readInstagram(t: Target, net: Net): Promise<ReadResult> {
  const { posts } = parseIgProfile(await net.instagramJson(igProfileUrl(t.username!)))
  return {
    top: posts.reduce((m, p) => Math.max(m, p.takenAt), 0),
    posts: posts.map((p) => ({
      num: p.takenAt,
      postId: `ig:${p.shortcode}`,
      subject: captionTitle(p.caption),
      writer: `@${t.username}`,
      menuName: p.isReel ? '릴스' : '게시물',
      writtenAt: p.takenAt,
      link: p.link,
      text: p.caption,
    })),
  }
}

/** 상태 키 · 확인 위치 키 */
export function cursorKey(t: Target): string {
  if (t.kind === 'naver') return `${t.cafeId}:${t.menuId ?? 0}`
  if (t.kind === 'board') return `b:${t.url}`
  return `ig:${t.username}`
}
