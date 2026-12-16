/** 방금 / 3분 전 / 2시간 전 / 어제 / 12월 3일 */
export function ago(ms: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return '방금'
  const m = Math.round(s / 60)
  if (m < 60) return `${m}분 전`
  const h = Math.round(m / 60)
  if (h < 24) return `${h}시간 전`
  const d = new Date(ms)
  const today = new Date(now)
  const yesterday = new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1)
  if (d >= yesterday) return '어제'
  return `${d.getMonth() + 1}월 ${d.getDate()}일`
}

/** 다음 확인까지: 2분 후 / 곧 */
export function until(ms: number, now = Date.now()): string {
  const m = Math.round((ms - now) / 60000)
  return m <= 0 ? '곧' : `${m}분 후`
}
