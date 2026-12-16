// 가벼운 기본 컨트롤. 애플 HIG 모양(둥근 버튼 · 세그먼트 · 스위치)을 CSS 만으로 그린다.
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'

type Variant = 'filled' | 'tinted' | 'gray' | 'plain'
type Size = 'sm' | 'md'

const VARIANT: Record<Variant, string> = {
  filled: 'bg-accent text-white hover:brightness-[1.06] active:brightness-95',
  tinted: 'bg-accent/[0.12] text-accent-ink hover:bg-accent/[0.17] active:bg-accent/[0.22]',
  gray: 'bg-black/[0.06] text-label hover:bg-black/[0.09] active:bg-black/[0.12]',
  plain: 'text-label-2 hover:bg-black/[0.06] hover:text-label active:bg-black/[0.1]',
}
const SIZE: Record<Size, string> = {
  sm: 'h-7 px-3 text-[13px]',
  md: 'h-9 px-4 text-[14px]',
}

export function Button({
  variant = 'filled',
  size = 'md',
  icon,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: Size; icon?: ReactNode }) {
  return (
    <button
      type="button"
      {...rest}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-semibold whitespace-nowrap transition select-none disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-[18px] ${VARIANT[variant]} ${SIZE[size]} ${className}`}
    >
      {icon}
      {children}
    </button>
  )
}

export function IconButton({ className = '', children, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...rest}
      className={`grid size-8 shrink-0 place-items-center rounded-full text-label-2 transition hover:bg-black/[0.07] hover:text-label active:bg-black/[0.11] disabled:pointer-events-none disabled:opacity-35 [&_svg]:size-[18px] ${className}`}
    >
      {children}
    </button>
  )
}

export function TextField({ className = '', ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      type="text"
      {...rest}
      className={`h-9 min-w-0 rounded-[10px] border border-black/[0.08] bg-white px-3 text-[14px] text-label outline-none transition placeholder:text-label-3 focus:border-accent focus:ring-3 focus:ring-accent/20 disabled:opacity-50 ${className}`}
    />
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  ...rest
}: {
  value: T
  options: { value: T; label: string }[]
  onChange: (v: T) => void
  'aria-label'?: string
}) {
  return (
    <div role="radiogroup" aria-label={rest['aria-label']} className="inline-flex rounded-[9px] bg-black/[0.06] p-0.5">
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={`h-7 rounded-[7px] px-2.5 text-[13px] transition ${on ? 'bg-white font-semibold text-label shadow-[0_1px_3px_rgba(0,0,0,0.12),0_0_0_0.5px_rgba(0,0,0,0.04)]' : 'text-label-2 hover:text-label'}`}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Switch({
  checked,
  onChange,
  size = 'md',
  ...rest
}: {
  checked: boolean
  onChange: (v: boolean) => void
  size?: Size
  'aria-label'?: string
}) {
  const box = size === 'sm' ? 'h-[22px] w-9' : 'h-[28px] w-[46px]'
  const knob = size === 'sm' ? 'size-[18px]' : 'size-6'
  const move = size === 'sm' ? 'translate-x-[14px]' : 'translate-x-[18px]'
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={rest['aria-label']}
      onClick={() => onChange(!checked)}
      className={`relative shrink-0 rounded-full p-0.5 transition-colors duration-200 ${box} ${checked ? 'bg-accent' : 'bg-black/[0.12]'}`}
    >
      <span
        className={`block rounded-full bg-white shadow-[0_2px_4px_rgba(0,0,0,0.18)] transition-transform duration-200 ${knob} ${checked ? move : 'translate-x-0'}`}
      />
    </button>
  )
}
