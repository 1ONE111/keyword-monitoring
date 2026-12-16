// 브라우저 미리보기용 가짜 API. 앱(Electron)에서는 쓰이지 않는다.
import type { AppSnapshot, CafeApi, Hit, Settings } from '@shared/types'
import { DEFAULT_SETTINGS } from '@shared/types'

const now = Date.now()
const min = 60_000
const hit = (i: number, cafeName: string, subject: string, writer: string, matched: string[], agoMin: number, read = false): Hit => ({
  key: `m${i}`,
  cafeId: i,
  cafeName,
  articleId: 1000 + i,
  subject,
  writer,
  menuName: '체험 후기',
  writtenAt: now - agoMin * min,
  foundAt: now - agoMin * min,
  link: `https://cafe.naver.com/sample/${1000 + i}`,
  matched,
  read,
})

export function createMockApi(): CafeApi {
  const params = new URLSearchParams(location.search)
  const empty = params.has('empty')
  let settings: Settings = {
    ...DEFAULT_SETTINGS,
    keywords: ['스파클', '체험단', '뷰티하늘'],
    cafes: [
      { id: 'a', inputUrl: '', cafeId: 1, cafeUrl: 'powderroom', cafeName: '파우더룸', enabled: true },
      { id: 'b', inputUrl: '', cafeId: 2, cafeUrl: 'remonterrace', cafeName: '레몬테라스', menuId: 7, menuName: '살림 체험단', enabled: true },
      { id: 'c', inputUrl: '', cafeId: 3, cafeUrl: 'momcafe', cafeName: '맘스홀릭 베이비', enabled: false },
    ],
  }
  let hits: Hit[] = empty
    ? []
    : [
        hit(1, '파우더룸', '스파클 수분크림 2주 사용 후기 (내돈내산 아님, 체험단)', '뷰티하늘', ['스파클', '뷰티하늘'], 2),
        hit(2, '레몬테라스', '[체험단] 스파클 세제 써보고 달라진 점', '살림왕주니', ['스파클', '체험단'], 14),
        hit(3, '파우더룸', '건성 피부 겨울 루틴 공유해요 + 스파클 앰플', '촉촉해', ['스파클'], 48),
        hit(4, '레몬테라스', '스파클 체험단 당첨 후기입니다', '두아이맘', ['스파클', '체험단'], 180, true),
        hit(5, '파우더룸', '요즘 쓰는 클렌저 정리 (스파클 포함)', '뷰티하늘', ['스파클', '뷰티하늘'], 1500, true),
      ]
  const listeners = new Set<(s: AppSnapshot) => void>()
  const snap = (): AppSnapshot => ({
    settings,
    hits,
    monitor: {
      running: true,
      checking: false,
      lastCheckedAt: now - 40_000,
      nextCheckAt: now + 2 * min,
      loggedIn: true,
      cafeStatus: params.has('error') ? { b: { state: 'error', message: '카페 멤버만 볼 수 있습니다.', needLogin: true, at: now } } : {},
    },
  })
  const emit = () => listeners.forEach((l) => l(snap()))
  return {
    getSnapshot: async () => snap(),
    onSnapshot: (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    saveSettings: async (p) => {
      settings = { ...settings, ...p }
      emit()
      return settings
    },
    resolveCafe: async (url) =>
      url.includes('cafe.naver.com')
        ? {
            ok: true,
            cafe: { id: String(Date.now()), inputUrl: url, cafeId: 9, cafeUrl: 'newcafe', cafeName: '새 카페', enabled: true },
            menus: [
              { menuId: 1, menuName: '자유게시판' },
              { menuId: 2, menuName: '체험단 후기' },
            ],
          }
        : { ok: false, message: '네이버 카페 링크가 아닙니다' },
    getMenus: async () => [
      { menuId: 1, menuName: '자유게시판' },
      { menuId: 7, menuName: '살림 체험단' },
    ],
    checkNow: async () => {},
    openLink: async (u) => void window.open(u),
    markRead: async (keys) => {
      hits = hits.map((h) => (keys === 'all' || keys.includes(h.key) ? { ...h, read: true } : h))
      emit()
    },
    clearHits: async () => {
      hits = []
      emit()
    },
    copyText: async (t) => navigator.clipboard?.writeText(t).catch(() => {}),
    openSettings: async () => {},
    hideWidget: async () => {},
    login: async () => true,
    logout: async () => {},
    closeWindow: async () => {},
  }
}
