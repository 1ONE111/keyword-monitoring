// 링크를 보고 어떤 종류의 감시 대상인지 정한다. 커뮤니티 이름은 팀 바이럴 리스트 기준.

import { parseCafeLink, type ParsedLink } from './naver'

/** 주소(등록 도메인) → 커뮤니티 이름 */
export const COMMUNITY_NAMES: Record<string, string> = {
  'ppomppu.co.kr': '뽐뿌',
  'donga.com': '엠엘비파크',
  'ygosu.com': '와이고수',
  'dogdrip.net': '개드립',
  'etoland.co.kr': '이토랜드',
  'azoomma.com': '아줌마닷컴',
  'momscafe.net': '맘스카페',
  'momsdiary.co.kr': '맘스다이어리',
  'miz.co.kr': '미즈',
  'deokjil.com': '덕질',
  '4flix.co.kr': '4flix',
  'dmitory.com': '디미토리',
  'fmkorea.com': '에펨코리아',
  'humoruniv.com': '웃긴대학',
  'zod.kr': '조드',
  'slrclub.com': 'SLR클럽',
  'bobaedream.co.kr': '보배드림',
  'inven.co.kr': '인벤',
  'dasaja.co.kr': '다사자',
  'rgo4.com': '알고사',
  'gasengi.com': '가생이닷컴',
  'itssa.co.kr': '잇싸',
  'city.kr': '시티',
  'yepan.net': '예판넷',
  'instiz.net': '인스티즈',
  'coolenjoy.net': '쿨엔조이',
  'quasarzone.com': '퀘이사존',
}

/** a.b.co.kr → b.co.kr, www.x.com → x.com */
export function registrableDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, '').split('.')
  const twoLevel = /^(co|or|ne|go|ac|re|pe)\.kr$/.test(parts.slice(-2).join('.'))
  return parts.slice(twoLevel ? -3 : -2).join('.')
}

export function communityName(url: string): string | undefined {
  try {
    const u = new URL(url)
    const reg = registrableDomain(u.hostname)
    // 같은 도메인에 커뮤니티가 둘 이상인 경우 (동아일보 → 엠엘비파크)
    if (reg === 'donga.com' && !u.hostname.startsWith('mlbpark')) return undefined
    return COMMUNITY_NAMES[reg]
  } catch {
    return undefined
  }
}

const IG_RESERVED = new Set(['p', 'reel', 'reels', 'explore', 'stories', 'accounts', 'direct', 'tv', 'about', 'developer', 'legal'])

/** instagram.com/계정, @계정 → 계정 이름 */
export function parseInstagram(input: string): string | null {
  const raw = input.trim()
  const at = raw.match(/^@([A-Za-z0-9._]{1,30})$/)
  if (at) return at[1].toLowerCase()
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (!/(^|\.)instagram\.com$/i.test(u.hostname)) return null
    const first = u.pathname.split('/').filter(Boolean)[0]
    if (!first || IG_RESERVED.has(first.toLowerCase()) || !/^[A-Za-z0-9._]{1,30}$/.test(first)) return null
    return first.toLowerCase()
  } catch {
    return null
  }
}

export type LinkKind =
  | { kind: 'naver'; parsed: ParsedLink }
  | { kind: 'naver-short'; url: string }
  | { kind: 'instagram'; username: string }
  | { kind: 'board'; url: string }

/** 붙여 넣은 링크가 무엇인지. 모르는 주소는 커뮤니티 게시판으로 본다. */
export function classifyLink(input: string): LinkKind | null {
  const raw = input.trim()
  if (!raw) return null
  if (/^(https?:\/\/)?naver\.me\//i.test(raw)) return { kind: 'naver-short', url: /^https?:/i.test(raw) ? raw : `https://${raw}` }
  const ig = parseInstagram(raw)
  if (ig) return { kind: 'instagram', username: ig }
  if (/(^|\/\/|\.)cafe\.naver\.com/i.test(raw) || /^[a-z0-9_-]{2,}$/i.test(raw)) {
    const parsed = parseCafeLink(raw)
    return parsed ? { kind: 'naver', parsed } : null
  }
  try {
    const u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`)
    if (!u.hostname.includes('.')) return null
    return { kind: 'board', url: u.toString() }
  } catch {
    return null
  }
}
