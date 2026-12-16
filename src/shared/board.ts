// 일반 커뮤니티 게시판 목록 해석. 사이트마다 파서를 따로 두지 않고,
// 목록 페이지의 링크 중 "같은 모양에 번호만 다른 링크"가 가장 많은 묶음을 글 목록으로 본다.
// 그누보드(bo_table/wr_id), 제로보드(id/no), XE·라이믹스(document_srl, /123456), 자체 게시판 대부분이 이 모양이다.

import { parse } from 'node-html-parser'
import { registrableDomain as registrable } from './sites'

export interface BoardPost {
  id: number
  title: string
  link: string
}

/** 글 번호로 쓰이는 주소 값 이름. 앞에 있을수록 우선. */
const ID_PARAMS = ['wr_id', 'document_srl', 'no', 'No', 'number', 'idx', 'num', 'articleId', 'article_id', 'nid', 'uid', 'seq', 'bno', 'b_no', 'id']
/** 글이 아니라 목록 상태를 바꾸는 값. 묶음을 나눌 때 무시한다. */
const VOLATILE = new Set(['page', 'p', 'cpage', 'sca', 'sfl', 'stx', 'sop', 'spt', 'sst', 'sod', 'sort', 'order', 'category', 'listStyle', 'm', 'mode', 'search_target', 'search_keyword', 'divpage', 'ss', 'kk', 'sn', 'cmt', 'comment', 'is_secret', 'utm_source'])
const NOT_POST = /\/(write|login|join|member|search|tag|profile|user|rss|ajax|api|scrap|report|vote|ad|banner)(\/|\b)/i


/** "제목 [12]" "제목 (3)" 처럼 붙는 댓글 수, 앞뒤 공백 정리. */
export function cleanTitle(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/\s*[[(]\s*\d{1,4}\s*[\])]\s*$/, '')
    .trim()
}

interface Candidate {
  id: number
  link: string
  text: string
}

function idOf(u: URL): { id: number; key: string } | null {
  for (const k of ID_PARAMS) {
    const v = u.searchParams.get(k)
    if (v && /^\d{3,}$/.test(v)) return { id: Number(v), key: `q:${k}` }
  }
  const segs = u.pathname.split('/').filter(Boolean)
  for (let i = segs.length - 1; i >= 0; i--) {
    const m = segs[i].match(/^(\d{3,})(\.html?)?$/)
    if (m) return { id: Number(m[1]), key: `p:${i}` }
  }
  return null
}

/** 같은 게시판의 글 링크끼리 같은 값이 되는 모양. 번호 자리만 비운다. */
function templateOf(u: URL, key: string): string {
  const segs = u.pathname.split('/').filter(Boolean)
  const path = key.startsWith('p:') ? segs.map((s, i) => (`p:${i}` === key ? '#' : s)).join('/') : segs.join('/')
  const params = [...u.searchParams.entries()]
    .filter(([k]) => `q:${k}` !== key && !VOLATILE.has(k))
    .map(([k, v]) => `${k}=${/^\d+$/.test(v) && k !== 'id' && k !== 'b' && k !== 'table' && k !== 'bo_table' ? '#' : v}`)
    .sort()
  return `${u.host}/${path}?${params.join('&')}`
}

/**
 * 목록 HTML 에서 글을 뽑는다. 최신 글이 먼저 오도록 번호 내림차순.
 * 글 묶음을 못 찾으면 빈 배열 (자바스크립트로 그리는 목록일 수 있다 — 호출하는 쪽이 브라우저 창으로 다시 읽는다).
 */
export function extractPosts(html: string, pageUrl: string, minPosts = 5): BoardPost[] {
  const root = parse(html, { blockTextElements: { script: false, style: false, noscript: false } })
  const base = new URL(pageUrl)
  const site = registrable(base.hostname)
  const groups = new Map<string, Map<number, Candidate>>()

  for (const a of root.querySelectorAll('a[href]')) {
    const href = a.getAttribute('href') ?? ''
    if (!href || href.startsWith('javascript:') || href.startsWith('#')) continue
    let u: URL
    try {
      u = new URL(href.replace(/&amp;/g, '&'), base)
    } catch {
      continue
    }
    if (!/^https?:$/.test(u.protocol) || registrable(u.hostname) !== site || NOT_POST.test(u.pathname)) continue
    if (/\.(css|js|png|jpe?g|gif|webp|svg|ico|mp4)$/i.test(u.pathname)) continue
    const found = idOf(u)
    if (!found) continue
    const text = cleanTitle(a.getAttribute('title') && a.text.trim().length < 2 ? a.getAttribute('title')! : a.text)
    u.hash = ''
    const tpl = templateOf(u, found.key)
    let g = groups.get(tpl)
    if (!g) groups.set(tpl, (g = new Map()))
    const prev = g.get(found.id)
    // 같은 글로 가는 링크가 여럿(썸네일·제목·댓글 수)이면 글자가 가장 긴 것을 제목으로
    if (!prev || text.length > prev.text.length) g.set(found.id, { id: found.id, link: u.toString(), text })
  }

  let best: Candidate[] = []
  let bestScore = 0
  for (const g of groups.values()) {
    const posts = [...g.values()].filter((c) => c.text.length >= 2 && !/^\d+$/.test(c.text))
    // 제목다운 글자 수가 있는 링크가 많은 묶음일수록 글 목록이다
    const score = posts.length + posts.reduce((s, c) => s + Math.min(c.text.length, 40), 0) / 40
    if (posts.length >= minPosts && score > bestScore) {
      best = posts
      bestScore = score
    }
  }
  return best.map((c) => ({ id: c.id, title: c.text, link: c.link })).sort((a, b) => b.id - a.id)
}

/** 페이지 제목에서 사이트 이름 후보. "자유게시판 - 사이트" → "자유게시판 - 사이트" 그대로 짧게. */
export function pageTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)
  return m ? m[1].replace(/\s+/g, ' ').trim().slice(0, 40) : ''
}

/** 바이트를 글자로. 헤더 → <meta charset> 순으로 인코딩을 찾는다 (EUC-KR 사이트가 아직 많다). */
export function decodeHtml(buf: ArrayBuffer | Uint8Array, contentType = ''): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf)
  let charset = contentType.match(/charset=["']?([\w-]+)/i)?.[1]
  if (!charset) {
    const head = new TextDecoder('latin1').decode(bytes.slice(0, 4096))
    charset = head.match(/<meta[^>]+charset=["']?([\w-]+)/i)?.[1]
  }
  charset = (charset || 'utf-8').toLowerCase()
  if (charset === 'ks_c_5601-1987' || charset === 'euc_kr' || charset === 'cp949') charset = 'euc-kr'
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return new TextDecoder('utf-8').decode(bytes)
  }
}

/** 보안 확인(봇 차단) 화면인지. */
export function isChallenge(html: string, status = 200): boolean {
  const head = html.slice(0, 30000)
  if (/Just a moment|Attention Required|cf-chl|challenge-platform|cf_chl_opt|ddos-guard|보안 확인이 필요|보안 시스템/i.test(head)) return true
  return status === 403 || status === 429 || status === 430 || status === 503
}
