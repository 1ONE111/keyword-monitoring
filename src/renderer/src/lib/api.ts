import type { CafeApi } from '@shared/types'

declare global {
  interface Window {
    cafe?: CafeApi
  }
}

/** 앱 안에서는 preload 의 API, 브라우저 미리보기(개발용)에서는 가짜 데이터. */
export async function getApi(): Promise<CafeApi> {
  if (window.cafe) return window.cafe
  const { createMockApi } = await import('./mock')
  return createMockApi()
}
