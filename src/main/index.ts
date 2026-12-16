import { join } from 'node:path'
import {
  BrowserWindow,
  Menu,
  Notification,
  Tray,
  app,
  clipboard,
  ipcMain,
  nativeImage,
  screen,
  shell,
} from 'electron'
import { API, parseGate, parseMenus } from '@shared/naver'
import { extractPosts, pageTitle } from '@shared/board'
import { classifyLink, communityName } from '@shared/sites'
import type { AppSnapshot, BoardMenu, Hit, LoginSite, ResolveResult, Settings, Target } from '@shared/types'
import { Monitor } from './monitor'
import { forgetWindowNeed, initSessions, isLoggedIn, login as loginWindow, logout as clearLogin, net, openVisible, sessionFor } from './net'
import { SourceError } from './sources'
import { Store } from './store'

const APP_ID = 'com.sparkle.keyword-monitoring'
const WIDGET = { width: 360, height: 520, margin: 12 }
const isDev = !!process.env.ELECTRON_RENDERER_URL

if (!app.requestSingleInstanceLock()) app.quit()
app.setAppUserModelId(APP_ID) // 윈도우 알림에 필요

let store: Store
let monitor: Monitor
let widget: BrowserWindow | null = null
let settingsWin: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

// ---------- 감시 대상 추가 ----------

const newId = (prefix: string | number) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`

/** 붙여 넣은 링크 하나를 감시 대상으로. 네이버 카페 · 인스타 계정 · 커뮤니티 게시판을 알아서 구분한다. */
async function resolveTarget(input: string): Promise<ResolveResult> {
  const inputUrl = input.trim()
  try {
    let kind = classifyLink(inputUrl)
    // naver.me 단축 링크는 따라가서 실제 주소를 얻는다
    if (kind?.kind === 'naver-short') {
      const res = await sessionFor('naver').fetch(kind.url)
      kind = classifyLink(res.url)
    }
    if (!kind || kind.kind === 'naver-short') return { ok: false, message: '알 수 없는 링크입니다' }

    if (kind.kind === 'naver') {
      const parsed = kind.parsed
      const info = parseGate(await net.naverJson(parsed.cafeUrl ? API.gateByUrl(parsed.cafeUrl) : API.gateById(parsed.cafeId!)))
      let menus: BoardMenu[] = []
      try {
        menus = parseMenus(await net.naverJson(API.menus(info.cafeId)))
      } catch {
        // 게시판 목록을 못 읽어도 카페 전체 감시는 된다
      }
      const menu = parsed.menuId ? menus.find((m) => m.menuId === parsed.menuId) : undefined
      return {
        ok: true,
        menus,
        target: {
          id: newId(info.cafeId),
          kind: 'naver',
          inputUrl,
          name: info.cafeName,
          enabled: true,
          cafeId: info.cafeId,
          cafeUrl: info.cafeUrl,
          menuId: parsed.menuId,
          menuName: menu?.menuName ?? (parsed.menuId ? `게시판 ${parsed.menuId}` : undefined),
        },
      }
    }

    if (kind.kind === 'instagram') {
      const loggedIn = await isLoggedIn('instagram')
      return {
        ok: true,
        menus: [],
        target: { id: newId('ig'), kind: 'instagram', inputUrl, name: `@${kind.username}`, enabled: true, username: kind.username },
        warning: loggedIn ? undefined : '인스타는 로그인해야 안정적으로 읽힙니다. 아래에서 인스타그램 로그인을 해 주세요',
      }
    }

    // 커뮤니티 게시판: 한 번 읽어서 글 목록이 보이는지 확인
    const url = kind.url
    const base: Target = { id: newId('b'), kind: 'board', inputUrl, url, name: communityName(url) ?? new URL(url).hostname, enabled: true }
    try {
      const html = await net.page(url)
      const posts = extractPosts(html, url)
      if (!communityName(url)) base.name = pageTitle(html) || base.name
      if (!posts.length) return { ok: false, message: '이 페이지에서 글 목록을 찾지 못했습니다. 게시판 목록 페이지 링크를 넣어 주세요' }
      return { ok: true, menus: [], target: base }
    } catch (e) {
      if (e instanceof SourceError && e.opts.needVerify) {
        return { ok: true, menus: [], target: base, warning: `${base.name}: 보안 확인이 필요합니다. 목록에서 [열기]를 눌러 한 번 통과해 주세요` }
      }
      throw e
    }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}

// ---------- 화면 ----------

function rendererUrl(view: 'widget' | 'settings') {
  return isDev ? `${process.env.ELECTRON_RENDERER_URL}#${view}` : null
}

function load(win: BrowserWindow, view: 'widget' | 'settings') {
  const url = rendererUrl(view)
  if (url) void win.loadURL(url)
  else void win.loadFile(join(__dirname, '../renderer/index.html'), { hash: view })
}

const webPreferences = () => ({
  preload: join(__dirname, '../preload/index.js'),
  contextIsolation: true,
  sandbox: true,
  nodeIntegration: false,
})

/** 작업 표시줄을 뺀 화면의 오른쪽 아래 구석. */
function widgetBounds() {
  const area = screen.getPrimaryDisplay().workArea
  return {
    x: area.x + area.width - WIDGET.width - WIDGET.margin,
    y: area.y + area.height - WIDGET.height - WIDGET.margin,
    width: WIDGET.width,
    height: WIDGET.height,
  }
}

function createWidget() {
  widget = new BrowserWindow({
    ...widgetBounds(),
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    maximizable: false,
    minimizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    alwaysOnTop: store.settings.alwaysOnTop,
    title: '키워드 모니터링',
    webPreferences: webPreferences(),
  })
  load(widget, 'widget')
  widget.once('ready-to-show', () => widget?.showInactive())
  widget.on('close', (e) => {
    if (!quitting) {
      e.preventDefault()
      widget?.hide()
    }
  })
  widget.on('closed', () => (widget = null))
}

function showWidget() {
  if (!widget) return createWidget()
  widget.setBounds(widgetBounds())
  widget.show()
  widget.focus()
}

function openSettings() {
  if (settingsWin) {
    settingsWin.show()
    settingsWin.focus()
    return
  }
  const isWin = process.platform === 'win32'
  settingsWin = new BrowserWindow({
    width: 560,
    height: 700,
    minWidth: 480,
    minHeight: 520,
    title: '키워드 모니터링 설정',
    backgroundColor: '#f2f2f7',
    show: false,
    autoHideMenuBar: true,
    ...(isWin
      ? { titleBarStyle: 'hidden' as const, titleBarOverlay: { color: '#f2f2f7', symbolColor: '#1d1d1f', height: 44 } }
      : {}),
    webPreferences: webPreferences(),
  })
  load(settingsWin, 'settings')
  settingsWin.once('ready-to-show', () => settingsWin?.show())
  settingsWin.on('closed', () => (settingsWin = null))
}

async function refreshLogin() {
  monitor.loggedIn = { naver: await isLoggedIn('naver'), instagram: await isLoggedIn('instagram') }
  broadcast()
}

async function login(site: LoginSite) {
  const ok = await loginWindow(site, settingsWin)
  await refreshLogin()
  if (ok) void monitor.checkNow()
  return ok
}

async function logout(site: LoginSite) {
  await clearLogin(site)
  await refreshLogin()
}

/** 커뮤니티·인스타를 보이는 창으로 열어 사람이 로그인·보안 확인을 하게 하고, 닫으면 그 대상만 다시 확인한다. */
async function openInApp(targetId: string) {
  const t = store.settings.targets.find((x) => x.id === targetId)
  if (!t || t.kind === 'naver') return
  const url = t.kind === 'board' ? t.url! : `https://www.instagram.com/${t.username}/`
  await openVisible(url, t.kind === 'instagram' ? 'instagram' : 'web', settingsWin)
  forgetWindowNeed(url)
  await refreshLogin()
  void monitor.checkNow(t.id)
}

// ---------- 상태 전달 ----------

function snapshot(): AppSnapshot {
  return { settings: store.settings, hits: store.hits, monitor: monitor.state }
}

function broadcast() {
  const snap = snapshot()
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('snapshot', snap)
  updateTray()
}

function updateTray() {
  if (!tray) return
  const unread = store.hits.filter((h) => !h.read).length
  tray.setToolTip(unread ? `키워드 모니터링 · 새 글 ${unread}개` : '키워드 모니터링')
}

function notify(hits: Hit[]) {
  if (!store.settings.notify || !Notification.isSupported()) return
  const show = (title: string, body: string, onClick: () => void) => {
    const n = new Notification({ title, body, icon: appIcon() })
    n.on('click', onClick)
    n.show()
  }
  if (hits.length <= 3) {
    for (const h of hits) {
      show(`새 글 · ${h.source}`, h.subject, () => {
        void shell.openExternal(h.link)
        store.markRead([h.key])
        broadcast()
      })
    }
  } else {
    const sources = [...new Set(hits.map((h) => h.source))].join(', ')
    show(`새 글 ${hits.length}개`, `${sources}\n${hits[0].subject}`, showWidget)
  }
}

function appIcon() {
  return nativeImage.createFromPath(join(__dirname, '../../resources/icon.png'))
}

function trayIcon() {
  const img = nativeImage.createFromPath(join(__dirname, '../../resources/tray.png'))
  return img.isEmpty() ? appIcon().resize({ width: 16, height: 16 }) : img
}

function createTray() {
  tray = new Tray(trayIcon())
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '위젯 보이기', click: showWidget },
      { label: '지금 확인', click: () => void monitor.checkNow() },
      { label: '설정', click: openSettings },
      { type: 'separator' },
      {
        label: '종료',
        click: () => {
          quitting = true
          app.quit()
        },
      },
    ]),
  )
  tray.on('click', () => (widget?.isVisible() ? widget.hide() : showWidget()))
  updateTray()
}

function applySettings(prev: Settings, next: Settings) {
  if (prev.alwaysOnTop !== next.alwaysOnTop) widget?.setAlwaysOnTop(next.alwaysOnTop)
  if (prev.launchAtLogin !== next.launchAtLogin && app.isPackaged) {
    app.setLoginItemSettings({ openAtLogin: next.launchAtLogin })
  }
  if (prev.intervalMin !== next.intervalMin) monitor.reschedule()
  // 대상이 새로 들어오거나 다시 켜지면 바로 확인한다
  const sig = (t: Target) => `${t.id}:${t.menuId ?? 0}:${t.enabled}`
  const before = new Set(prev.targets.map(sig))
  // 시작 날짜를 앞당기면 그 사이 글을 찾으러 바로 확인한다
  if (next.targets.some((t) => t.enabled && !before.has(sig(t))) || next.sinceAt < prev.sinceAt) void monitor.checkNow()
}

function registerIpc() {
  ipcMain.handle('getSnapshot', () => snapshot())
  ipcMain.handle('saveSettings', (_e, patch: Partial<Settings>) => {
    const prev = store.settings
    const next = store.setSettings(patch)
    applySettings(prev, next)
    broadcast()
    return next
  })
  ipcMain.handle('resolveTarget', (_e, url: string) => resolveTarget(url))
  ipcMain.handle('getMenus', async (_e, cafeId: number) => parseMenus(await net.naverJson(API.menus(cafeId))))
  ipcMain.handle('checkNow', async () => {
    await monitor.checkNow()
  })
  ipcMain.handle('openLink', async (_e, url: string) => {
    // 찾은 글 링크만 기본 브라우저로 연다
    if (/^https?:\/\//.test(url) && store.hits.some((h) => h.link === url)) await shell.openExternal(url)
  })
  ipcMain.handle('markRead', (_e, keys: string[] | 'all') => {
    store.markRead(keys)
    broadcast()
  })
  ipcMain.handle('clearHits', () => {
    store.clearHits()
    broadcast()
  })
  ipcMain.handle('removeHits', (_e, keys: string[]) => {
    store.removeHits(keys)
    broadcast()
  })
  ipcMain.handle('resetAll', async () => {
    await monitor.whenIdle()
    store.clearHits()
    store.resetCursors()
    broadcast()
    await monitor.checkNow()
  })
  ipcMain.handle('copyText', (_e, text: string) => clipboard.writeText(text))
  ipcMain.handle('openSettings', () => openSettings())
  ipcMain.handle('hideWidget', () => widget?.hide())
  ipcMain.handle('login', (_e, site: LoginSite) => login(site))
  ipcMain.handle('logout', (_e, site: LoginSite) => logout(site))
  ipcMain.handle('openInApp', (_e, id: string) => openInApp(id))
  ipcMain.handle('closeWindow', (e) => BrowserWindow.fromWebContents(e.sender)?.close())
}

app.on('second-instance', showWidget)
app.on('before-quit', () => (quitting = true))
// 창을 다 닫아도 트레이에 남는다
app.on('window-all-closed', () => {})

void app.whenReady().then(async () => {
  store = new Store(join(app.getPath('userData'), 'data.json'))
  initSessions()

  monitor = new Monitor({ net, store })
  monitor.loggedIn = { naver: await isLoggedIn('naver'), instagram: await isLoggedIn('instagram') }
  monitor.on('state', broadcast)
  monitor.on('hits', (hits: Hit[]) => {
    notify(hits)
    broadcast()
  })

  registerIpc()
  createTray()
  createWidget()
  screen.on('display-metrics-changed', () => widget?.setBounds(widgetBounds()))
  if (!store.settings.targets.length) openSettings()
  monitor.start()
  if (isDev) widget?.webContents.openDevTools({ mode: 'detach' })
})
