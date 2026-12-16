import { useEffect, useState, type ReactNode } from 'react'
import { HugeiconsIcon } from '@hugeicons/react'
import { Alert02Icon, Cancel01Icon, CheckmarkCircle02Icon, Delete02Icon } from '@hugeicons/core-free-icons'
import { GlassButton, GlassTabs } from '@/components/liquid-glass'
import { GlassInput } from '@/components/liquid-glass/glass-input'
import { Switch } from '@/components/liquid-glass/controls/Switch'
import { cleanKeywords } from '@shared/naver'
import type { AppSnapshot, BoardMenu, CafeApi, CafeTarget, Settings as S } from '@shared/types'
import { ago } from '@/lib/time'

const INTERVALS = ['0', '1', '3', '5', '10', '30'] as const

export function Settings({ api, snap }: { api: CafeApi; snap: AppSnapshot }) {
  const { settings, monitor } = snap
  const save = (patch: Partial<S>) => void api.saveSettings(patch)

  return (
    <div className="flex h-full flex-col">
      {/* 윈도우에서는 오른쪽에 창 버튼이 겹쳐 그려진다 */}
      <div className="drag flex h-11 shrink-0 items-center px-5 text-[13px] font-medium text-label-2">키워드 모니터링</div>
      <div className="scroll-soft min-h-0 flex-1 overflow-y-auto px-5 pb-10">
        <h1 className="mt-1 mb-6 px-1 text-[28px] font-bold tracking-tight">설정</h1>

        <CafeSection api={api} settings={settings} snap={snap} save={save} />
        <KeywordSection settings={settings} save={save} />

        <Section title="확인" footer="수동으로 두면 위젯의 새로고침 버튼을 누를 때만 확인합니다. 네이버에 너무 자주 요청하면 막힐 수 있어 1분보다 짧게는 할 수 없습니다.">
          <Row label="확인 간격">
            <GlassTabs
              aria-label="확인 간격"
              size="sm"
              value={String(settings.intervalMin) as (typeof INTERVALS)[number]}
              onValueChange={(v) => save({ intervalMin: Number(v) })}
              options={INTERVALS.map((v) => ({ value: v, label: v === '0' ? '수동' : `${v}분` }))}
            />
          </Row>
          <ToggleRow label="윈도우 알림" description="새 글이 오면 화면 구석에 알림을 띄웁니다" checked={settings.notify} onChange={(v) => save({ notify: v })} />
          <ToggleRow label="위젯 항상 위에" description="다른 창에 가려지지 않게 합니다" checked={settings.alwaysOnTop} onChange={(v) => save({ alwaysOnTop: v })} />
          <ToggleRow label="컴퓨터를 켜면 실행" checked={settings.launchAtLogin} onChange={(v) => save({ launchAtLogin: v })} />
        </Section>

        <Section title="네이버 계정" footer="멤버만 글을 볼 수 있는 카페는 로그인해야 읽힙니다. 로그인 정보는 이 컴퓨터에만 남습니다.">
          <Row
            label={monitor.loggedIn ? '로그인됨' : '로그인 안 됨'}
            icon={
              <span className={`size-2 rounded-full ${monitor.loggedIn ? 'bg-green' : 'bg-label-3'}`} aria-hidden />
            }
          >
            {monitor.loggedIn ? (
              <GlassButton size="sm" material="tinted" className="border border-black/10 bg-white text-label" onClick={() => api.logout()}>
                로그아웃
              </GlassButton>
            ) : (
              <GlassButton size="sm" material="tinted" className="bg-[#03c75a] text-white" onClick={() => api.login()}>
                네이버 로그인
              </GlassButton>
            )}
          </Row>
        </Section>
      </div>
    </div>
  )
}

// ---------- 카페 ----------

function CafeSection({ api, settings, snap, save }: { api: CafeApi; settings: S; snap: AppSnapshot; save: (p: Partial<S>) => void }) {
  const [link, setLink] = useState('')
  const [error, setError] = useState('')
  const [menus, setMenus] = useState<Record<number, BoardMenu[]>>({})

  useEffect(() => {
    for (const c of settings.cafes) {
      if (menus[c.cafeId]) continue
      void api
        .getMenus(c.cafeId)
        .then((m) => setMenus((prev) => ({ ...prev, [c.cafeId]: m })))
        .catch(() => setMenus((prev) => ({ ...prev, [c.cafeId]: [] })))
    }
  }, [settings.cafes, api, menus])

  const add = async () => {
    // 한 줄 입력칸에 여러 줄을 붙이면 줄바꿈이 사라지므로 http 앞에서도 나눈다
    const lines = link
      .split(/[\s,]+|(?=https?:\/\/)/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!lines.length) return
    setError('')
    const added: CafeTarget[] = []
    const failed: string[] = []
    const retry: string[] = []
    for (const l of lines) {
      const r = await api.resolveCafe(l)
      if (!r.ok) {
        failed.push(`${l}: ${r.message}`)
        retry.push(l)
        continue
      }
      const all = [...settings.cafes, ...added]
      if (all.some((c) => c.cafeId === r.cafe.cafeId && (c.menuId ?? 0) === (r.cafe.menuId ?? 0))) {
        failed.push(`${r.cafe.cafeName}${r.cafe.menuName ? ` · ${r.cafe.menuName}` : ''}: 이미 추가한 카페입니다`)
        continue
      }
      added.push(r.cafe)
      setMenus((prev) => ({ ...prev, [r.cafe.cafeId]: r.menus }))
    }
    if (added.length) save({ cafes: [...settings.cafes, ...added] })
    setLink(retry.join(', '))
    setError(failed.join('\n'))
  }

  const update = (id: string, patch: Partial<CafeTarget>) =>
    save({ cafes: settings.cafes.map((c) => (c.id === id ? { ...c, ...patch } : c)) })

  return (
    <Section
      title="카페"
      footer="카페 주소, 게시판 링크, 글 링크 아무거나 붙여 넣으면 됩니다. 여러 개는 한 번에 붙여 넣어도 됩니다. 처음 추가한 카페는 지금 있는 글을 기준으로 삼고, 그 뒤에 올라온 글부터 알립니다."
      plain
    >
      <form
        className="mb-4 flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          void add()
        }}
      >
        <GlassInput
          material="tinted"
          className="w-full flex-1 bg-white"
          placeholder="https://cafe.naver.com/…"
          value={link}
          onChange={(e) => setLink(e.currentTarget.value)}
          clearLabel="지우기"
          aria-label="카페 링크"
        />
        <GlassButton type="submit" material="tinted" className="bg-accent text-white" disabled={!link.trim()}>
          추가
        </GlassButton>
      </form>
      {error && (
        <div className="mb-3 flex gap-2 rounded-xl bg-red/10 px-3 py-2 text-[12px] leading-snug whitespace-pre-line text-[#c4271b]">
          <HugeiconsIcon icon={Alert02Icon} className="mt-px size-4 shrink-0" />
          {error}
        </div>
      )}

      {settings.cafes.length > 0 && (
        <Card>
          {settings.cafes.map((c) => {
            const st = snap.monitor.cafeStatus[c.id]
            const list = menus[c.cafeId]
            return (
              <div key={c.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`truncate text-[15px] font-medium ${c.enabled ? '' : 'text-label-3'}`}>{c.cafeName}</span>
                    {st?.state === 'ok' && (
                      <HugeiconsIcon icon={CheckmarkCircle02Icon} className="size-3.5 shrink-0 text-green" aria-label={`${ago(st.checkedAt)} 확인`} />
                    )}
                  </div>
                  <div className="mt-0.5 flex items-center gap-1 text-[12px] text-label-2">
                    <select
                      aria-label={`${c.cafeName} 게시판`}
                      className="max-w-[220px] cursor-pointer truncate rounded-md bg-transparent py-0.5 pr-1 outline-none hover:bg-black/5 focus-visible:ring-2 focus-visible:ring-accent/50"
                      value={c.menuId ?? 0}
                      onChange={(e) => {
                        const id = Number(e.currentTarget.value)
                        const m = list?.find((x) => x.menuId === id)
                        update(c.id, { menuId: id || undefined, menuName: m?.menuName })
                      }}
                    >
                      <option value={0}>전체 게시판</option>
                      {c.menuId && !list?.some((m) => m.menuId === c.menuId) && <option value={c.menuId}>{c.menuName}</option>}
                      {list?.map((m) => (
                        <option key={m.menuId} value={m.menuId}>
                          {m.menuName}
                        </option>
                      ))}
                    </select>
                    <span>·</span>
                    <span className="truncate">cafe.naver.com/{c.cafeUrl}</span>
                  </div>
                  {st?.state === 'error' && (
                    <div className="mt-1 text-[12px] text-[#c4271b]">
                      {st.message}
                      {st.needLogin && !snap.monitor.loggedIn && ' 아래에서 네이버 로그인을 해 주세요.'}
                    </div>
                  )}
                </div>
                <Switch size="sm" label="" color="#ff6a00" checked={c.enabled} onChange={(v) => update(c.id, { enabled: v })} />
                <button
                  aria-label={`${c.cafeName} 삭제`}
                  onClick={() => save({ cafes: settings.cafes.filter((x) => x.id !== c.id) })}
                  className="grid size-8 place-items-center rounded-full text-label-3 transition hover:bg-red/10 hover:text-red"
                >
                  <HugeiconsIcon icon={Delete02Icon} className="size-4" />
                </button>
              </div>
            )
          })}
        </Card>
      )}
    </Section>
  )
}

// ---------- 키워드 ----------

function KeywordSection({ settings, save }: { settings: S; save: (p: Partial<S>) => void }) {
  const [text, setText] = useState('')
  const add = () => {
    const next = cleanKeywords([...settings.keywords, ...text.split(/[,\n]/)])
    save({ keywords: next })
    setText('')
  }
  return (
    <Section
      title="키워드"
      footer="띄어쓰기와 대소문자는 무시합니다. 키워드가 하나도 없으면 모든 새 글을 알립니다. 체험단 닉네임을 넣으면 그 사람이 쓴 글을 찾을 수 있습니다."
      plain
    >
      <form
        className="mb-4 flex items-start gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <GlassInput
          material="tinted"
          className="w-full flex-1 bg-white"
          placeholder="키워드 (쉼표로 여러 개)"
          value={text}
          onChange={(e) => setText(e.currentTarget.value)}
          clearLabel="지우기"
          aria-label="키워드"
        />
        <GlassButton type="submit" material="tinted" className="bg-accent text-white" disabled={!text.trim()}>
          추가
        </GlassButton>
      </form>
      <Card>
        {settings.keywords.length > 0 && (
          <div className="flex flex-wrap gap-1.5 px-4 py-3">
            {settings.keywords.map((k) => (
              <span key={k} className="flex h-8 items-center gap-1 rounded-full bg-accent/10 pr-1 pl-3 text-[14px] font-medium text-accent-ink">
                {k}
                <button
                  aria-label={`${k} 삭제`}
                  onClick={() => save({ keywords: settings.keywords.filter((x) => x !== k) })}
                  className="grid size-6 place-items-center rounded-full transition hover:bg-accent/15"
                >
                  <HugeiconsIcon icon={Cancel01Icon} className="size-3.5" />
                </button>
              </span>
            ))}
          </div>
        )}
        <ToggleRow
          label="작성자 닉네임도 검사"
          description="제목뿐 아니라 글쓴이 닉네임에 키워드가 있어도 알립니다"
          checked={settings.matchWriter}
          onChange={(v) => save({ matchWriter: v })}
        />
      </Card>
    </Section>
  )
}

// ---------- 레이아웃 ----------

function Section({ title, footer, children, plain }: { title: string; footer?: string; children: ReactNode; plain?: boolean }) {
  return (
    <section className="mb-8">
      <h2 className="px-1 pb-2 text-[13px] font-semibold text-label-2">{title}</h2>
      {plain ? children : <Card>{children}</Card>}
      {footer && <p className="px-1 pt-2 text-[12px] leading-relaxed text-label-2">{footer}</p>}
    </section>
  )
}

function Card({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-sep overflow-hidden rounded-2xl bg-white shadow-[0_0_0_0.5px_rgba(0,0,0,0.04)]">{children}</div>
}

function Row({ label, icon, children }: { label: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-12 items-center gap-3 px-4 py-2">
      {icon}
      <span className="flex-1 text-[15px]">{label}</span>
      {children}
    </div>
  )
}

function ToggleRow({ label, description, checked, onChange }: { label: string; description?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="flex min-h-12 cursor-pointer items-center gap-3 px-4 py-2.5">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[15px]">{label}</span>
        {description && <span className="mt-0.5 text-[12px] text-label-2">{description}</span>}
      </span>
      <Switch size="md" label="" checked={checked} onChange={onChange} color="#ff6a00" />
    </label>
  )
}
