import { describe, expect, it } from 'vitest'
import { EXTRA_COLUMNS, SHEET_COLUMNS, toTsv } from '@shared/sheet'
import type { Hit } from '@shared/types'

const hit = (over: Partial<Hit>): Hit => ({
  key: 'k',
  cafeId: 1,
  cafeName: '카페',
  articleId: 1,
  subject: '제목',
  writer: '작성자',
  menuName: '게시판',
  writtenAt: new Date(2026, 11, 16, 9, 5).getTime(),
  foundAt: 0,
  link: 'https://cafe.naver.com/abc/1',
  matched: ['체험단'],
  read: false,
  ...over,
})

describe('toTsv', () => {
  it('writes 날짜 · 제목 · 링크, oldest first', () => {
    const a = hit({ subject: '나중 글', writtenAt: new Date(2026, 11, 17).getTime(), link: 'L2' })
    const b = hit({ subject: '먼저 글', link: 'L1' })
    expect(toTsv([a, b])).toBe('2026-12-16\t먼저 글\tL1\n2026-12-17\t나중 글\tL2')
  })
  it('keeps one post on one row', () => {
    expect(toTsv([hit({ subject: '탭\t과\n줄바꿈' })]).split('\n')).toHaveLength(1)
  })
  it('adds a header and takes other columns', () => {
    const cols = [...SHEET_COLUMNS, EXTRA_COLUMNS.writer]
    expect(toTsv([hit({})], { header: true, columns: cols }).split('\n')[0]).toBe('날짜\t제목\t링크\t작성자')
  })
})
