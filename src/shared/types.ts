export type TargetKind = 'naver' | 'board' | 'instagram'

/** 감시할 곳 한 군데: 네이버 카페(게시판), 커뮤니티 게시판, 인스타 계정. */
export interface Target {
  /** 앱 내부 id */
  id: string
  kind: TargetKind
  /** 사용자가 넣은 원래 링크 */
  inputUrl: string
  /** 화면에 보이는 이름 (카페 이름, 커뮤니티 이름, @계정) */
  name: string
  enabled: boolean

  // 네이버 카페
  cafeId?: number
  /** cafe.naver.com/{cafeUrl} 의 영문 주소 */
  cafeUrl?: string
  /** 게시판 하나만 볼 때 그 게시판 id. 없으면 카페 전체 */
  menuId?: number
  menuName?: string

  // 커뮤니티: 글 목록 페이지 주소
  url?: string

  // 인스타: 계정 이름 (@ 빼고)
  username?: string
}

export interface Settings {
  targets: Target[]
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
  /** 이 시각(ms, 그날 0시) 이후 글부터 찾는다. 0 이면 처음 켤 때 정한다 (기본 7일 전) */
  sinceAt: number
}

/** 키워드에 걸린 새 글 한 개. */
export interface Hit {
  /** `${대상 종류}:${어디}:${글 번호}` — 같은 글을 두 번 알리지 않게 */
  key: string
  kind: TargetKind
  /** 어디서 찾았나 (카페 이름, 커뮤니티 이름, @계정) */
  source: string
  subject: string
  writer: string
  /** 게시판 이름 (네이버 카페), 인스타는 '릴스'/'게시물' */
  menuName: string
  /** 글 작성 시각 (ms). 커뮤니티처럼 알 수 없으면 0 */
  writtenAt: number
  /** 앱이 찾은 시각 (ms) */
  foundAt: number
  link: string
  /** 걸린 키워드. 키워드 없이 모든 글을 볼 때는 빈 배열 */
  matched: string[]
  read: boolean
}

export type TargetStatus =
  | { state: 'idle' }
  | { state: 'ok'; checkedAt: number; /** 예: 너무 많아 일부만 찾음 */ note?: string }
  | {
      state: 'error'
      message: string
      /** 로그인하면 풀리는 오류 */
      needLogin?: boolean
      /** 보안 확인(봇 차단)을 사람이 한 번 통과해야 하는 오류 */
      needVerify?: boolean
      at: number
    }

export interface MonitorState {
  running: boolean
  checking: boolean
  lastCheckedAt?: number
  nextCheckAt?: number
  status: Record<string, TargetStatus>
  /** 확인 중일 때 지금 하는 일 (예: "맘스홀릭 · 지난 글 12쪽") */
  progress?: string
  loggedIn: { naver: boolean; instagram: boolean }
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
  targets: [],
  keywords: [],
  matchWriter: true,
  intervalMin: 3,
  alwaysOnTop: false,
  launchAtLogin: false,
  notify: true,
  sinceAt: 0,
}

/** n일 전 0시 (로컬 시각). n = 0 이면 오늘 0시 */
export function daysAgo(n: number, now = Date.now()): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - n)
  return d.getTime()
}

export const DEFAULT_SINCE_DAYS = 7

export type ResolveResult = { ok: true; target: Target; menus: BoardMenu[]; warning?: string } | { ok: false; message: string }

export type LoginSite = 'naver' | 'instagram'

/** 렌더러에 노출되는 API (preload 에서 구현). */
export interface CafeApi {
  getSnapshot(): Promise<AppSnapshot>
  onSnapshot(cb: (s: AppSnapshot) => void): () => void
  saveSettings(patch: Partial<Settings>): Promise<Settings>
  resolveTarget(url: string): Promise<ResolveResult>
  getMenus(cafeId: number): Promise<BoardMenu[]>
  checkNow(): Promise<void>
  openLink(url: string): Promise<void>
  markRead(keys: string[] | 'all'): Promise<void>
  /** 위젯 목록 비우기 (다시 찾지 않음) */
  clearHits(): Promise<void>
  /** 몇 개만 목록에서 빼기 */
  removeHits(keys: string[]): Promise<void>
  /** 찾은 글 · 확인 위치를 모두 지우고 「찾는 기간」부터 다시 찾기 */
  resetAll(): Promise<void>
  copyText(text: string): Promise<void>
  openSettings(): Promise<void>
  hideWidget(): Promise<void>
  login(site: LoginSite): Promise<boolean>
  logout(site: LoginSite): Promise<void>
  /** 커뮤니티·인스타를 앱 안 브라우저 창으로 연다. 로그인이나 보안 확인을 사람이 한 번 통과할 때. 닫으면 다시 확인한다 */
  openInApp(targetId: string): Promise<void>
  closeWindow(): Promise<void>
}
