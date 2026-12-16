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
  session,
  shell,
  type Session,
} from 'electron'
import { API, parseCafeLink, parseGate, parseMenus } from '@shared/naver'
import type { AppSnapshot, BoardMenu, CafeTarget, Hit, Settings } from '@shared/types'
import { Monitor } from './monitor'
import { Store } from './store'

const APP_ID = 'com.sparkle.keyword-monitoring'
const WIDGET = { width: 360, height: 520, margin: 12 }
const isDev = !!process.env.ELECTRON_RENDERER_URL

if (!app.requestSingleInstanceLock()) app.quit()
app.setAppUserModelId(APP_ID) // 윈도우 알림에 필요

let store: Store
let monitor: Monitor
let naver: Session
let widget: BrowserWindow | null = null
let settingsWin: BrowserWindow | null = null
let tray: Tray | null = null
let quitting = false

// ---------- 네이버 요청 ----------

/** 로그인 쿠키가 들어 있는 세션으로 요청한다. 멤버 공개 게시판도 읽힌다. */
async function fetchJson(url: string): Promise<unknown> {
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

async function isLoggedIn(): Promise<boolean> {
  const cookies = await naver.cookies.get({ domain: '.naver.com', name: 'NID_AUT' })
  return cookies.length > 0
}

async function resolveCafe(input: string): Promise<{ ok: true; cafe: CafeTarget; menus: BoardMenu[] } | { ok: false; message: string }> {
  try {
    let link = input.trim()
    // naver.me 단축 링크는 따라가서 실제 주소를 얻는다
    if (/^(https?:\/\/)?naver\.me\//i.test(link)) {
      const res = await naver.fetch(/^https?:/i.test(link) ? link : `https://${link}`)
      link = res.url
    }
    const parsed = parseCafeLink(link)
    if (!parsed) return { ok: false, message: '네이버 카페 링크가 아닙니다' }
    const info = parseGate(await fetchJson(parsed.cafeUrl ? API.gateByUrl(parsed.cafeUrl) : API.gateById(parsed.cafeId!)))
    let menus: BoardMenu[] = []
    try {
      menus = parseMenus(await fetchJson(API.menus(info.cafeId)))
    } catch {
      // 게시판 목록을 못 읽어도 카페 전체 감시는 된다
    }
    const menu = parsed.menuId ? menus.find((m) => m.menuId === parsed.menuId) : undefined
    return {
      ok: true,
      menus,
      cafe: {
        id: `${info.cafeId}-${Date.now().toString(36)}`,
        inputUrl: input.trim(),
        cafeId: info.cafeId,
        cafeUrl: info.cafeUrl,
        cafeName: info.cafeName,
        menuId: parsed.menuId,
        menuName: menu?.menuName ?? (parsed.menuId ? `게시판 ${parsed.menuId}` : undefined),
        enabled: true,
      },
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

/** 네이버 로그인 창. 로그인 쿠키(NID_AUT)가 생기면 닫는다. */
function login(): Promise<boolean> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      width: 460,
      height: 680,
      title: '네이버 로그인',
      parent: settingsWin ?? undefined,
      modal: !!settingsWin,
      autoHideMenuBar: true,
      webPreferences: { session: naver, contextIsolation: true, sandbox: true },
    })
    let done = false
    const finish = async (ok: boolean) => {
      if (done) return
      done = true
      naver.cookies.removeListener('changed', onCookie)
      monitor.loggedIn = await isLoggedIn()
      broadcast()
      if (!win.isDestroyed()) win.close()
      resolve(ok)
      if (ok) void monitor.checkNow()
    }
    const onCookie = (_e: unknown, cookie: Electron.Cookie, _cause: string, removed: boolean) => {
      if (!removed && cookie.name === 'NID_AUT') setTimeout(() => void finish(true), 800)
    }
    naver.cookies.on('changed', onCookie)
    win.on('closed', () => void finish(false))
    void win.loadURL('https://nid.naver.com/nidlogin.login?mode=form&url=https%3A%2F%2Fcafe.naver.com%2F')
  })
}

async function logout() {
  await naver.clearStorageData({ storages: ['cookies'] })
  monitor.loggedIn = false
  broadcast()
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
      show(`새 글 · ${h.cafeName}`, h.subject, () => {
        void shell.openExternal(h.link)
        store.markRead([h.key])
        broadcast()
      })
    }
  } else {
    const cafes = [...new Set(hits.map((h) => h.cafeName))].join(', ')
    show(`새 글 ${hits.length}개`, `${cafes}\n${hits[0].subject}`, showWidget)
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
  // 카페가 새로 들어오면 바로 기준점을 잡는다
  const before = new Set(prev.cafes.map((c) => `${c.cafeId}:${c.menuId ?? 0}:${c.enabled}`))
  if (next.cafes.some((c) => !before.has(`${c.cafeId}:${c.menuId ?? 0}:${c.enabled}`))) void monitor.checkNow()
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
  ipcMain.handle('resolveCafe', (_e, url: string) => resolveCafe(url))
  ipcMain.handle('getMenus', async (_e, cafeId: number) => parseMenus(await fetchJson(API.menus(cafeId))))
  ipcMain.handle('checkNow', async () => {
    await monitor.checkNow()
  })
  ipcMain.handle('openLink', async (_e, url: string) => {
    if (/^https:\/\/(m\.)?cafe\.naver\.com\//.test(url)) await shell.openExternal(url)
  })
  ipcMain.handle('markRead', (_e, keys: string[] | 'all') => {
    store.markRead(keys)
    broadcast()
  })
  ipcMain.handle('clearHits', () => {
    store.clearHits()
    broadcast()
  })
  ipcMain.handle('copyText', (_e, text: string) => clipboard.writeText(text))
  ipcMain.handle('openSettings', () => openSettings())
  ipcMain.handle('hideWidget', () => widget?.hide())
  ipcMain.handle('login', () => login())
  ipcMain.handle('logout', () => logout())
  ipcMain.handle('closeWindow', (e) => BrowserWindow.fromWebContents(e.sender)?.close())
}

app.on('second-instance', showWidget)
app.on('before-quit', () => (quitting = true))
// 창을 다 닫아도 트레이에 남는다
app.on('window-all-closed', () => {})

void app.whenReady().then(async () => {
  store = new Store(join(app.getPath('userData'), 'data.json'))
  naver = session.fromPartition('persist:naver')
  // "Electron/..." 이 붙은 브라우저 정보는 빼고 보낸다
  naver.setUserAgent(naver.getUserAgent().replace(/\s(Electron|keyword-monitoring|키워드 모니터링)\/\S+/g, ''))

  monitor = new Monitor({ fetchJson, store })
  monitor.loggedIn = await isLoggedIn()
  monitor.on('state', broadcast)
  monitor.on('hits', (hits: Hit[]) => {
    notify(hits)
    broadcast()
  })

  registerIpc()
  createTray()
  createWidget()
  screen.on('display-metrics-changed', () => widget?.setBounds(widgetBounds()))
  if (!store.settings.cafes.length) openSettings()
  monitor.start()
  if (isDev) widget?.webContents.openDevTools({ mode: 'detach' })
})
