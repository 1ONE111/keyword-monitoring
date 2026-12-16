// 사이트에 실제로 요청하는 부분. 로그인 쿠키를 사이트별 세션에 따로 둔다.
//
// 커뮤니티 글 목록을 읽는 순서
//   1) 크롬과 같은 네트워크로 바로 요청 (Electron 은 크롬 엔진이라 일반 브라우저 요청과 같다)
//   2) 보안 확인 화면이 오거나 글이 안 보이면, 보이지 않는 브라우저 창에서 페이지를 열어 다 그려질 때까지 기다린다
//      (자바스크립트로 쿠키를 만들거나 목록을 그리는 사이트, 잠깐 기다리면 넘어가는 확인 화면)
//   3) 그래도 확인 화면이면 사람이 한 번 통과해야 한다 → 설정에서 [열기] 로 창을 띄워 직접 통과. 쿠키는 앱에 남는다

import { BrowserWindow, session, type Session } from 'electron'
import { decodeHtml, extractPosts, isChallenge } from '@shared/board'
import { IG_APP_ID } from '@shared/instagram'
import type { LoginSite } from '@shared/types'
import { SourceError, type Net } from './sources'

const WINDOW_WAIT_MS = 20_000

let naver: Session
let web: Session
let instagram: Session
/** 바로 요청하면 막혀서 창으로 읽어야 하는 사이트 (앱을 켜 있는 동안 기억) */
const needsWindow = new Set<string>()

/** "Electron/..." 이 붙은 브라우저 정보는 빼고 보낸다. 보통 크롬과 같게. */
function plainUserAgent(ses: Session) {
  ses.setUserAgent(ses.getUserAgent().replace(/\s(Electron|keyword-monitoring|키워드 모니터링)\/\S+/g, ''))
}

export function initSessions() {
  naver = session.fromPartition('persist:naver')
  web = session.fromPartition('persist:web')
  instagram = session.fromPartition('persist:instagram')
  for (const s of [naver, web, instagram]) plainUserAgent(s)
}

export const sessionFor = (site: LoginSite | 'web') => (site === 'naver' ? naver : site === 'instagram' ? instagram : web)

async function naverJson(url: string): Promise<unknown> {
  const res = await naver.fetch(url, {
    headers: { Referer: 'https://cafe.naver.com/', Accept: 'application/json, text/plain, */*' },
  })
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`네이버 응답이 올바르지 않습니다 (HTTP ${res.status})`)
  }
}

/** 보이지 않는 창에서 페이지를 열고, 글 목록이 보일 때까지 기다린다. */
async function pageInWindow(url: string): Promise<string> {
  const win = new BrowserWindow({
    show: false,
    width: 1280,
    height: 900,
    webPreferences: { session: web, sandbox: true, contextIsolation: true, backgroundThrottling: false },
  })
  win.webContents.setAudioMuted(true)
  try {
    win.loadURL(url).catch(() => {}) // 확인 화면이 다른 주소로 넘기면 첫 로드는 실패로 끝날 수 있다
    const until = Date.now() + WINDOW_WAIT_MS
    let html = ''
    while (Date.now() < until) {
      await new Promise((r) => setTimeout(r, 1000))
      if (win.isDestroyed()) break
      html = await win.webContents.executeJavaScript('document.documentElement.outerHTML').catch(() => '')
      if (html && !isChallenge(html) && extractPosts(html, win.webContents.getURL() || url).length) return html
    }
    if (!html || isChallenge(html)) {
      throw new SourceError('보안 확인이 필요합니다. 설정의 [열기]로 한 번 통과해 주세요', { needVerify: true })
    }
    return html
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

async function page(url: string): Promise<string> {
  const host = new URL(url).hostname
  if (!needsWindow.has(host)) {
    try {
      const res = await web.fetch(url, {
        headers: {
          Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.6',
        },
      })
      const html = decodeHtml(await res.arrayBuffer(), res.headers.get('content-type') ?? '')
      if (res.ok && !isChallenge(html, res.status) && extractPosts(html, res.url || url).length) return html
    } catch {
      // 연결이 끊기는 사이트도 창으로는 열리는 경우가 있다
    }
    needsWindow.add(host)
  }
  const html = await pageInWindow(url)
  return html
}

async function instagramJson(url: string): Promise<unknown> {
  const res = await instagram.fetch(url, {
    headers: {
      'x-ig-app-id': IG_APP_ID,
      'X-Requested-With': 'XMLHttpRequest',
      Accept: '*/*',
      Referer: 'https://www.instagram.com/',
    },
  })
  const text = await res.text()
  if (res.status === 401 || res.status === 403 || /^\s*</.test(text)) {
    throw new SourceError('인스타 로그인이 필요합니다. 설정에서 인스타그램 로그인을 해 주세요', { needLogin: true })
  }
  if (res.status === 429) throw new SourceError('인스타가 잠시 요청을 막았습니다. 확인 간격을 늘려 주세요')
  try {
    return JSON.parse(text)
  } catch {
    throw new SourceError(`인스타 응답이 올바르지 않습니다 (HTTP ${res.status})`)
  }
}

export const net: Net = { naverJson, page, instagramJson }

/** 사이트를 앱 안 창으로 열었으니 다음엔 바로 요청부터 다시 시도한다. */
export function forgetWindowNeed(url: string) {
  try {
    needsWindow.delete(new URL(url).hostname)
  } catch {
    // 주소가 아니면 무시
  }
}

// ---------- 로그인 ----------

const LOGIN: Record<LoginSite, { url: string; cookie: string; domain: string }> = {
  naver: {
    url: 'https://nid.naver.com/nidlogin.login?mode=form&url=https%3A%2F%2Fcafe.naver.com%2F',
    cookie: 'NID_AUT',
    domain: '.naver.com',
  },
  instagram: { url: 'https://www.instagram.com/accounts/login/', cookie: 'sessionid', domain: '.instagram.com' },
}

export async function isLoggedIn(site: LoginSite): Promise<boolean> {
  const { cookie, domain } = LOGIN[site]
  return (await sessionFor(site).cookies.get({ domain, name: cookie })).length > 0
}

/** 로그인 창. 로그인 쿠키가 생기면 닫는다. */
export function login(site: LoginSite, parent: BrowserWindow | null): Promise<boolean> {
  const { url, cookie } = LOGIN[site]
  const ses = sessionFor(site)
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 460,
      height: 720,
      title: site === 'naver' ? '네이버 로그인' : '인스타그램 로그인',
      parent: parent ?? undefined,
      modal: !!parent,
      autoHideMenuBar: true,
      webPreferences: { session: ses, contextIsolation: true, sandbox: true },
    })
    let done = false
    const finish = (ok: boolean) => {
      if (done) return
      done = true
      ses.cookies.removeListener('changed', onCookie)
      if (!win.isDestroyed()) win.close()
      resolve(ok)
    }
    const onCookie = (_e: unknown, c: Electron.Cookie, _cause: string, removed: boolean) => {
      if (!removed && c.name === cookie) setTimeout(() => finish(true), 800)
    }
    ses.cookies.on('changed', onCookie)
    win.on('closed', () => finish(false))
    void win.loadURL(url)
  })
}

export async function logout(site: LoginSite) {
  await sessionFor(site).clearStorageData({ storages: ['cookies'] })
}

/** 커뮤니티·인스타 페이지를 보이는 창으로 연다 (로그인, 보안 확인 통과). 창을 닫으면 끝난다. */
export function openVisible(url: string, site: 'web' | 'instagram', parent: BrowserWindow | null): Promise<void> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 1100,
      height: 800,
      title: '확인 후 이 창을 닫으면 다시 확인합니다',
      parent: parent ?? undefined,
      autoHideMenuBar: true,
      webPreferences: { session: sessionFor(site), contextIsolation: true, sandbox: true },
    })
    win.on('page-title-updated', (e) => e.preventDefault()) // 안내 문구를 창 제목에 유지
    win.on('closed', () => resolve())
    void win.loadURL(url)
  })
}
