// 시트 붙여넣기 양식. 팀 시트 양식이 정해지면 이 파일의 SHEET_COLUMNS 만 고치면 된다.
// 복사하면 탭으로 나눈 줄(TSV)이 클립보드에 들어가서, 구글 시트·엑셀에 붙이면 칸이 나뉘어 들어간다.

import type { Hit } from './types'

export interface SheetColumn {
  /** 머리글 (헤더 포함 복사 시) */
  label: string
  value: (h: Hit) => string
}

const pad = (n: number) => String(n).padStart(2, '0')

/** 2026-12-16 처럼. 시트가 날짜로 알아보는 형식. */
export function formatDate(ms: number): string {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function formatDateTime(ms: number): string {
  const d = new Date(ms)
  return `${formatDate(ms)} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

/** 지금 양식: 날짜 · 제목 · 링크 */
export const SHEET_COLUMNS: SheetColumn[] = [
  { label: '날짜', value: (h) => formatDate(h.writtenAt || h.foundAt) },
  { label: '제목', value: (h) => h.subject },
  { label: '링크', value: (h) => h.link },
]

/**
 * 양식에 더 넣을 수 있는 칸. 필요하면 SHEET_COLUMNS 에 옮겨 순서대로 넣는다.
 */
export const EXTRA_COLUMNS = {
  dateTime: { label: '작성 일시', value: (h) => formatDateTime(h.writtenAt || h.foundAt) },
  cafe: { label: '카페', value: (h) => h.cafeName },
  board: { label: '게시판', value: (h) => h.menuName },
  writer: { label: '작성자', value: (h) => h.writer },
  keyword: { label: '키워드', value: (h) => h.matched.join(', ') },
} satisfies Record<string, SheetColumn>

/** 칸 안에 탭·줄바꿈이 있으면 칸이 밀리므로 공백으로 바꾼다. */
const cell = (s: string) => s.replace(/[\t\r\n]+/g, ' ').trim()

/** 글 목록을 시트에 붙일 TSV 로. 오래된 글이 위로 오게 정렬한다. */
export function toTsv(hits: Hit[], opts: { header?: boolean; columns?: SheetColumn[] } = {}): string {
  const cols = opts.columns ?? SHEET_COLUMNS
  const rows = [...hits]
    .sort((a, b) => (a.writtenAt || a.foundAt) - (b.writtenAt || b.foundAt))
    .map((h) => cols.map((c) => cell(c.value(h))).join('\t'))
  if (opts.header) rows.unshift(cols.map((c) => c.label).join('\t'))
  return rows.join('\n')
}
