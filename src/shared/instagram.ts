// 인스타 계정의 최근 게시물(사진·릴스) 해석. 인스타 웹이 프로필을 그릴 때 받는 응답을 쓴다.

export const IG_APP_ID = '936619743392459'

export const igProfileUrl = (username: string) =>
  `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`

/** 더 예전 게시물 (로그인 세션 필요). maxId 는 앞 응답의 next_max_id */
export const igFeedUrl = (userId: string, maxId?: string) =>
  `https://www.instagram.com/api/v1/feed/user/${encodeURIComponent(userId)}/?count=12${maxId ? `&max_id=${encodeURIComponent(maxId)}` : ''}`

export interface IgPost {
  shortcode: string
  caption: string
  takenAt: number
  isReel: boolean
  link: string
}

interface Node {
  shortcode?: string
  code?: string
  taken_at_timestamp?: number
  is_video?: boolean
  product_type?: string
  edge_media_to_caption?: { edges?: { node?: { text?: string } }[] }
}

export class IgError extends Error {
  constructor(
    message: string,
    readonly needLogin: boolean,
  ) {
    super(message)
  }
}

export function parseIgProfile(body: unknown): { fullName: string; userId: string; hasMore: boolean; posts: IgPost[] } {
  const b = body as { data?: { user?: { id?: string; full_name?: string; is_private?: boolean; edge_owner_to_timeline_media?: { edges?: { node: Node }[]; page_info?: { has_next_page?: boolean } } } }; message?: string; require_login?: boolean }
  if (b?.require_login) throw new IgError('인스타 로그인이 필요합니다', true)
  const user = b?.data?.user
  if (!user) throw new IgError(b?.message || '인스타 계정을 찾지 못했습니다', false)
  const edges = user.edge_owner_to_timeline_media?.edges ?? []
  if (user.is_private && !edges.length) throw new IgError('비공개 계정입니다', false)
  const posts = edges
    .map(({ node }) => {
      const shortcode = node.shortcode ?? node.code ?? ''
      const isReel = node.product_type === 'clips'
      return {
        shortcode,
        caption: node.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
        takenAt: (node.taken_at_timestamp ?? 0) * 1000,
        isReel,
        link: `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${shortcode}/`,
      }
    })
    .filter((p) => p.shortcode)
    .sort((a, b) => b.takenAt - a.takenAt)
  return {
    fullName: user.full_name ?? '',
    userId: String(user.id ?? ''),
    hasMore: !!user.edge_owner_to_timeline_media?.page_info?.has_next_page,
    posts,
  }
}

interface FeedItem {
  code?: string
  taken_at?: number
  product_type?: string
  caption?: { text?: string } | null
}

/** 사용자 피드 응답 (api/v1/feed/user). */
export function parseIgFeed(body: unknown): { posts: IgPost[]; nextMaxId?: string } {
  const b = body as { items?: FeedItem[]; more_available?: boolean; next_max_id?: string; require_login?: boolean; message?: string; status?: string }
  if (b?.require_login) throw new IgError('인스타 로그인이 필요합니다', true)
  if (!Array.isArray(b?.items)) throw new IgError(b?.message || '인스타 게시물을 읽지 못했습니다', false)
  const posts = b.items
    .filter((i) => i.code)
    .map((i) => {
      const isReel = i.product_type === 'clips'
      return {
        shortcode: i.code!,
        caption: i.caption?.text ?? '',
        takenAt: (i.taken_at ?? 0) * 1000,
        isReel,
        link: `https://www.instagram.com/${isReel ? 'reel' : 'p'}/${i.code}/`,
      }
    })
  return { posts, nextMaxId: b.more_available && b.next_max_id ? b.next_max_id : undefined }
}

/** 캡션 첫 줄을 제목으로 (해시태그 줄은 건너뜀). */
export function captionTitle(caption: string): string {
  const lines = caption
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
  const first = lines.find((l) => !/^(#\S+\s*)+$/.test(l)) ?? lines[0] ?? ''
  return first.length > 80 ? `${first.slice(0, 80)}…` : first || '(캡션 없음)'
}
