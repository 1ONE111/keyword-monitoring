// 인스타 계정의 최근 게시물(사진·릴스) 해석. 인스타 웹이 프로필을 그릴 때 받는 응답을 쓴다.

export const IG_APP_ID = '936619743392459'

export const igProfileUrl = (username: string) =>
  `https://www.instagram.com/api/v1/users/web_profile_info/?username=${encodeURIComponent(username)}`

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

export function parseIgProfile(body: unknown): { fullName: string; posts: IgPost[] } {
  const b = body as { data?: { user?: { full_name?: string; is_private?: boolean; edge_owner_to_timeline_media?: { edges?: { node: Node }[] } } }; message?: string; require_login?: boolean }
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
  return { fullName: user.full_name ?? '', posts }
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
