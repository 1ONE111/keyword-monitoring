/** 감시할 카페 한 곳. */
export interface CafeTarget {
  /** 앱 내부 id */
  id: string
  /** 사용자가 넣은 원래 링크 */
  inputUrl: string
  cafeId: number
  /** cafe.naver.com/{cafeUrl} 의 영문 주소 */
  cafeUrl: string
  cafeName: string
  /** 게시판 하나만 볼 때 그 게시판 id. 없으면 카페 전체 */
  menuId?: number
  menuName?: string
  enabled: boolean
}

export interface Settings {
  cafes: CafeTarget[]
  /** 공통 키워드. 비어 있으면 모든 새 글을 알림 */
  keywords: string[]
  /** 작성자 닉네임도 키워드로 검사 (체험단 닉네임 감시용) */
  matchWriter: boolean
  /** 확인 간격(분). 0 이면 자동 확인을 끄고 새로고침 버튼으로만 확인 */
  intervalMin: number
  alwaysOnTop: boolean
  launchAtLogin: boolean
  /** 윈도우 알림 띄우기 */
  notify: boolean
}

/** 키워드에 걸린 새 글 한 개. */
export interface Hit {
  /** `${cafeId}:${articleId}` */
  key: string
  cafeId: number
  cafeName: string
  articleId: number
  subject: string
  writer: string
  menuName: string
  /** 글 작성 시각 (ms) */
  writtenAt: number
  /** 앱이 찾은 시각 (ms) */
  foundAt: number
  link: string
  /** 걸린 키워드. 키워드 없이 모든 글을 볼 때는 빈 배열 */
  matched: string[]
  read: boolean
}

export type CafeStatus =
  | { state: 'idle' }
  | { state: 'ok'; checkedAt: number }
  | { state: 'error'; message: string; needLogin?: boolean; at: number }

export interface MonitorState {
  running: boolean
  checking: boolean
  lastCheckedAt?: number
  nextCheckAt?: number
  cafeStatus: Record<string, CafeStatus>
  loggedIn: boolean
}

export interface AppSnapshot {
  settings: Settings
  hits: Hit[]
  monitor: MonitorState
}

export interface BoardMenu {
  menuId: number
  menuName: string
}

export const DEFAULT_SETTINGS: Settings = {
  cafes: [],
  keywords: [],
  matchWriter: true,
  intervalMin: 3,
  alwaysOnTop: false,
  launchAtLogin: false,
  notify: true,
}

/** 렌더러에 노출되는 API (preload 에서 구현). */
export interface CafeApi {
  getSnapshot(): Promise<AppSnapshot>
  onSnapshot(cb: (s: AppSnapshot) => void): () => void
  saveSettings(patch: Partial<Settings>): Promise<Settings>
  resolveCafe(url: string): Promise<{ ok: true; cafe: CafeTarget; menus: BoardMenu[] } | { ok: false; message: string }>
  getMenus(cafeId: number): Promise<BoardMenu[]>
  checkNow(): Promise<void>
  openLink(url: string): Promise<void>
  markRead(keys: string[] | 'all'): Promise<void>
  clearHits(): Promise<void>
  copyText(text: string): Promise<void>
  openSettings(): Promise<void>
  hideWidget(): Promise<void>
  login(): Promise<boolean>
  logout(): Promise<void>
  closeWindow(): Promise<void>
}
