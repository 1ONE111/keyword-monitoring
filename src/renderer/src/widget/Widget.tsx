import { useMemo, useState } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import {
  Alert02Icon,
  Copy01Icon,
  MinusSignIcon,
  Notification03Icon,
  RefreshIcon,
  Settings02Icon,
  Tick02Icon,
  TickDouble02Icon,
} from '@hugeicons/core-free-icons'
import { GlassButton, GlassButtonGroup, GlassButtonGroupItem } from '@/components/liquid-glass'
import { toTsv } from '@shared/sheet'
import type { AppSnapshot, CafeApi, Hit } from '@shared/types'
import { ago } from '@/lib/time'
import { useTick } from '@/lib/useSnapshot'

export function Widget({ api, snap }: { api: CafeApi; snap: AppSnapshot }) {
  useTick()
  const { settings, hits, monitor } = snap
  const unread = hits.filter((h) => !h.read)
  const errors = settings.targets
    .filter((t) => t.enabled)
    .flatMap((t) => {
      const s = monitor.status[t.id]
      return s?.state === 'error' ? [{ target: t, status: s }] : []
    })
  const [copied, setCopied] = useState(false)

  const copy = async (list: Hit[]) => {
    await api.copyText(toTsv(list))
    await api.markRead(list.map((h) => h.key))
    setCopied(true)
    setTimeout(() => setCopied(false), 1800)
  }

  const activeCafes = settings.targets.filter((t) => t.enabled).length

  return (
    <div className="h-full p-2.5">
      <div className="relative isolate flex h-full flex-col overflow-hidden rounded-[26px] shadow-[0_22px_50px_-14px_rgba(15,23,42,0.45),0_0_0_0.5px_rgba(15,23,42,0.14)]">
        <Backdrop />

        <header className="drag flex h-[60px] shrink-0 items-center gap-3 pr-3 pl-5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 text-[15px] font-semibold tracking-tight">
              키워드 모니터링
              {unread.length > 0 && (
                <span className="rounded-full bg-accent px-1.5 py-px text-[11px] leading-4 font-semibold text-white tabular-nums">
                  {unread.length}
                </span>
              )}
            </div>
            <StatusLine snap={snap} errorCount={errors.length} activeCafes={activeCafes} />
          </div>
          <GlassButtonGroup size="sm" aria-label="위젯 메뉴" className="no-drag">
            <GlassButtonGroupItem aria-label="새로고침" title="새로고침 (지금 바로 확인)" onClick={() => void api.checkNow()} disabled={monitor.checking || !activeCafes}>
              <HugeiconsIcon icon={RefreshIcon} className={monitor.checking ? 'spin' : ''} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="설정" onClick={() => void api.openSettings()}>
              <HugeiconsIcon icon={Settings02Icon} />
            </GlassButtonGroupItem>
            <GlassButtonGroupItem aria-label="숨기기" onClick={() => void api.hideWidget()}>
              <HugeiconsIcon icon={MinusSignIcon} />
            </GlassButtonGroupItem>
          </GlassButtonGroup>
        </header>

        {errors.length > 0 && (
          <button
            onClick={() => void api.openSettings()}
            className="mx-3 mb-1 flex items-center gap-2 rounded-xl bg-red/10 px-3 py-2 text-left text-[12px] leading-snug text-[#c4271b] transition hover:bg-red/15"
          >
            <HugeiconsIcon icon={Alert02Icon} className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">
              <b className="font-semibold">{errors[0].target.name}</b> · {errors[0].status.state === 'error' && errors[0].status.message}
              {errors.length > 1 && ` 외 ${errors.length - 1}곳`}
            </span>
            {errors.some((e) => e.status.state === 'error' && (e.status.needLogin || e.status.needVerify)) && (
              <span className="shrink-0 font-semibold">확인하기</span>
            )}
          </button>
        )}

        <main className="scroll-soft min-h-0 flex-1 overflow-y-auto px-2 pb-1">
          {hits.length === 0 ? (
            <Empty hasCafes={!!settings.targets.length} keywords={settings.keywords.length} cafes={activeCafes} onSettings={() => void api.openSettings()} />
          ) : (
            <HitList hits={hits} api={api} onCopy={(h) => void copy([h])} />
          )}
        </main>

        {hits.length > 0 && (
          <footer className="flex h-16 shrink-0 items-center gap-2 border-t border-black/[0.06] px-4">
            <GlassButton
              material="tinted"
              className="flex-1 bg-accent text-white"
              icon={<HugeiconsIcon icon={copied ? Tick02Icon : Copy01Icon} />}
              iconPosition="start"
              onClick={() => copy(unread.length ? unread : hits)}
            >
              {copied ? '복사됨 · 시트에 붙여넣기' : unread.length ? `새 글 ${unread.length}개 복사` : `전체 ${hits.length}개 복사`}
            </GlassButton>
            <GlassButton
              aria-label="모두 읽음"
              className="w-10 !px-0"
              tint={0.4}
              disabled={!unread.length}
              onClick={() => void api.markRead('all')}
            >
              <HugeiconsIcon icon={TickDouble02Icon} />
            </GlassButton>
          </footer>
        )}
      </div>
    </div>
  )
}

/** 글래스가 굴절시킬 은은한 배경. 엔진이 DOM 의 그라디언트를 읽어 유리 뒤를 그린다. */
function Backdrop() {
  return (
    <div aria-hidden className="absolute inset-0 -z-10 bg-[#f4f6fb]">
      <div className="absolute inset-0 bg-[radial-gradient(120%_70%_at_0%_0%,rgba(122,162,255,0.42),transparent_60%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(90%_60%_at_100%_10%,rgba(196,160,255,0.38),transparent_62%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(110%_60%_at_80%_110%,rgba(255,196,160,0.40),transparent_60%)]" />
      <div className="absolute inset-0 bg-white/45" />
    </div>
  )
}

function StatusLine({ snap, errorCount, activeCafes }: { snap: AppSnapshot; errorCount: number; activeCafes: number }) {
  const { monitor, settings } = snap
  let dot = 'bg-green'
  const last = monitor.lastCheckedAt ? `${ago(monitor.lastCheckedAt)} 확인` : '아직 확인 전'
  let text = settings.intervalMin > 0 ? `${settings.intervalMin}분마다 · ${last}` : `수동 · ${last}`
  if (!activeCafes) {
    dot = 'bg-label-3'
    text = '감시 중인 곳 없음'
  } else if (monitor.checking) {
    dot = 'bg-accent pulse-dot'
    text = `${activeCafes}곳 확인 중…`
  } else if (errorCount) {
    dot = 'bg-red'
    text = `${errorCount}곳 확인 실패`
  }
  return (
    <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-label-2">
      <span className={`size-1.5 rounded-full ${dot}`} />
      <span className="truncate">{text}</span>
    </div>
  )
}

function HitList({ hits, api, onCopy }: { hits: Hit[]; api: CafeApi; onCopy: (h: Hit) => void }) {
  const groups = useMemo(() => {
    const unread = hits.filter((h) => !h.read)
    const read = hits.filter((h) => h.read)
    return [
      { title: '새 글', items: unread },
      { title: '확인한 글', items: read },
    ].filter((g) => g.items.length)
  }, [hits])

  return (
    <>
      {groups.map((g) => (
        <section key={g.title} className="pt-1">
          <h2 className="px-3 pt-2 pb-1 text-[12px] font-semibold text-label-2">{g.title}</h2>
          <ul>
            {g.items.map((h) => (
              <HitRow key={h.key} hit={h} api={api} onCopy={() => onCopy(h)} />
            ))}
          </ul>
        </section>
      ))}
    </>
  )
}

function HitRow({ hit, api, onCopy }: { hit: Hit; api: CafeApi; onCopy: () => void }) {
  const open = () => {
    void api.openLink(hit.link)
    if (!hit.read) void api.markRead([hit.key])
  }
  return (
    <li className="row-in group relative">
      <button
        onClick={open}
        title={hit.link}
        className="flex w-full items-start gap-2.5 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-white/70 active:bg-white/90"
      >
        <span className={`mt-[7px] size-2 shrink-0 rounded-full ${hit.read ? 'bg-transparent' : 'bg-accent'}`} />
        <span className="min-w-0 flex-1 pr-7">
          <span className="flex items-center gap-1 text-[12px] text-label-2">
            <span className="truncate font-medium text-label/80">{hit.source}</span>
            <span>·</span>
            <span className="shrink-0">{ago(hit.writtenAt || hit.foundAt)}</span>
            {hit.writer && hit.writer !== hit.source && (
              <>
                <span>·</span>
                <span className="truncate">{hit.writer}</span>
              </>
            )}
          </span>
          <span
            className={`mt-0.5 line-clamp-2 text-[14px] leading-[1.35] ${hit.read ? 'font-normal text-label/70' : 'font-semibold text-label'}`}
          >
            {hit.subject}
          </span>
          {hit.matched.length > 0 && (
            <span className="mt-1.5 flex flex-wrap gap-1">
              {hit.matched.map((k) => (
                <span key={k} className="rounded-md bg-accent/10 px-1.5 py-px text-[11px] font-medium text-accent-ink">
                  {k}
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
      <button
        aria-label="이 글 복사"
        title="날짜 · 제목 · 링크 복사"
        onClick={onCopy}
        className="absolute top-2.5 right-2.5 grid size-7 place-items-center rounded-full text-label-2 opacity-0 transition group-hover:opacity-100 hover:bg-black/5 hover:text-label focus-visible:opacity-100"
      >
        <HugeiconsIcon icon={Copy01Icon} className="size-3.5" />
      </button>
    </li>
  )
}

function Empty({ hasCafes, keywords, cafes, onSettings }: { hasCafes: boolean; keywords: number; cafes: number; onSettings: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 px-8 pb-6 text-center">
      <div className="grid size-14 place-items-center rounded-full bg-white/70 text-accent-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]">
        <HugeiconsIcon icon={Notification03Icon} className="size-6" />
      </div>
      {hasCafes ? (
        <>
          <div className="text-[15px] font-semibold">아직 새 글이 없어요</div>
          <div className="text-[13px] leading-relaxed text-label-2">
            {cafes}곳 · {keywords ? `키워드 ${keywords}개` : '모든 새 글'}를 지켜보는 중입니다.
            <br />
            새 글이 올라오면 여기와 알림으로 알려 드려요.
          </div>
        </>
      ) : (
        <>
          <div className="text-[15px] font-semibold">지켜볼 곳을 추가하세요</div>
          <div className="text-[13px] leading-relaxed text-label-2">네이버 카페 · 커뮤니티 게시판 · 인스타 계정 링크와 키워드를 넣으면 새 글을 찾아 알려 드려요.</div>
          <GlassButton material="tinted" className="mt-1 bg-accent text-white" onClick={onSettings}>
            설정 열기
          </GlassButton>
        </>
      )}
    </div>
  )
}
