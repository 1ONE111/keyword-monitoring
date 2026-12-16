// 브라우저 미리보기용 가짜 API. 앱(Electron)에서는 쓰이지 않는다.
import type { AppSnapshot, CafeApi, Hit, Settings } from '@shared/types'
import { DEFAULT_SETTINGS, daysAgo } from '@shared/types'

const now = Date.now()
const min = 60_000
const hit = (i: number, source: string, subject: string, writer: string, matched: string[], agoMin: number, read = false, kind: Hit['kind'] = 'naver'): Hit => ({
  key: `m${i}`,
  kind,
  source,
  subject,
  writer,
  menuName: kind === 'instagram' ? '릴스' : '체험 후기',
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
    sinceAt: daysAgo(7),
    targets: [
      { id: 'a', kind: 'naver', inputUrl: '', cafeId: 1, cafeUrl: 'powderroom', name: '파우더룸', enabled: true },
      { id: 'b', kind: 'naver', inputUrl: '', cafeId: 2, cafeUrl: 'remonterrace', name: '레몬테라스', menuId: 7, menuName: '살림 체험단', enabled: true },
      { id: 'c', kind: 'board', inputUrl: '', url: 'https://www.ppomppu.co.kr/zboard/zboard.php?id=freeboard', name: '뽐뿌', enabled: true },
      { id: 'd', kind: 'board', inputUrl: '', url: 'https://www.dogdrip.net/dogdrip', name: '개드립', enabled: true },
      { id: 'e', kind: 'instagram', inputUrl: '', username: 'sparkle.official', name: '@sparkle.official', enabled: true },
      { id: 'f', kind: 'naver', inputUrl: '', cafeId: 3, cafeUrl: 'imsanbu', name: '맘스홀릭 베이비', enabled: false },
    ],
  }
  let hits: Hit[] = empty
    ? []
    : [
        hit(1, '파우더룸', '스파클 수분크림 2주 사용 후기 (내돈내산 아님, 체험단)', '뷰티하늘', ['스파클', '뷰티하늘'], 2),
        hit(2, '레몬테라스', '[체험단] 스파클 세제 써보고 달라진 점', '살림왕주니', ['스파클', '체험단'], 14),
        hit(6, '@sparkle.official', '겨울 보습 루틴 3단계, 스파클 앰플로 끝', '@sparkle.official', ['스파클'], 25, false, 'instagram'),
        hit(3, '개드립', '스파클 세제 광고 이번엔 좀 웃기네', '', ['스파클'], 48, false, 'board'),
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
      loggedIn: { naver: true, instagram: false },
      status: params.has('error')
        ? {
            b: { state: 'error', message: '카페 멤버만 볼 수 있습니다.', needLogin: true, at: now },
            c: { state: 'error', message: '보안 확인이 필요합니다. 설정의 [열기]로 한 번 통과해 주세요', needVerify: true, at: now },
          }
        : {
            a: { state: 'ok', checkedAt: now, note: '글이 많아 최근 10,000개(12월 12일까지)만 찾았습니다' },
            d: { state: 'ok', checkedAt: now },
          },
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
    resolveTarget: async (url) =>
      url.includes('cafe.naver.com')
        ? {
            ok: true,
            target: { id: String(Date.now()), kind: 'naver', inputUrl: url, cafeId: 9, cafeUrl: 'newcafe', name: '새 카페', enabled: true },
            menus: [
              { menuId: 1, menuName: '자유게시판' },
              { menuId: 2, menuName: '체험단 후기' },
            ],
          }
        : { ok: false, message: '알 수 없는 링크입니다' },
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
    removeHits: async (keys) => {
      hits = hits.filter((h) => !keys.includes(h.key))
      emit()
    },
    resetAll: async () => {
      hits = []
      emit()
    },
    copyText: async (t) => navigator.clipboard?.writeText(t).catch(() => {}),
    openSettings: async () => {},
    hideWidget: async () => {},
    login: async () => true,
    logout: async () => {},
    openInApp: async () => {},
    closeWindow: async () => {},
  }
}
