// Help buttons, tiles, badges and small charts shared by the Financial analysis sections.
import { createContext, useContext, useId, useState } from 'react'
import {
  ArrowDownRight, ArrowUpRight, Banknote, CircleEllipsis, Flame, HandCoins, HelpCircle, Home, Landmark, Megaphone,
  Percent, Receipt, ShoppingBasket, TrendingUp, Truck, UserPlus, Users, UtensilsCrossed, Wrench, Zap,
} from 'lucide-react'
import WorkspaceDialog from '../WorkspaceDialog'
import { ChartGradient } from '../charts/ChartKit'
import { smoothPath } from '../../lib/chartScale'
import { Shimmer } from '../PageShimmer'
import { ANALYSIS_SERIES_COLORS } from '../../lib/accountingAnalysis'
import { formatCompactCurrency, formatCurrency, formatPercent } from '../../lib/formatCurrency'
import { RollingText, RollingValue } from '../RollingNumber'

export const GROUP_COLORS = { salaries: ANALYSIS_SERIES_COLORS[0], bazaar: ANALYSIS_SERIES_COLORS[2], meals: ANALYSIS_SERIES_COLORS[3], other: ANALYSIS_SERIES_COLORS[1] }

// Icon chip colours by meaning. They are the chart series colours, so a tile
// and the chart beside it speak the same colour; the chip class tints them.
export const CHIP_COLORS = { green: '#1d7a52', orange: '#ff5a00', blue: '#2a78d6', red: '#c4262c', teal: '#1baf7a', purple: '#4a3aa7', amber: '#eda100', pink: '#e87ba4', gray: '#8a857d' }

// One icon and one colour per spending or income category, the same on every
// card of Financial analysis, so a category is recognised before its name is read.
const CATEGORY_VISUALS = {
  salaries: [Users, 'blue'],
  salary_cook: [Users, 'blue'], salary_manager: [Users, 'blue'], salary_waiter: [Users, 'blue'], salary_other: [Users, 'blue'],
  salary_one_time: [UserPlus, 'pink'],
  rent: [Home, 'purple'],
  utilities: [Zap, 'amber'],
  products_bazaar: [ShoppingBasket, 'teal'],
  employee_meals: [UtensilsCrossed, 'teal'],
  charcoal: [Flame, 'orange'],
  equipment: [Wrench, 'gray'],
  repair: [Wrench, 'gray'],
  tax: [Landmark, 'red'],
  delivery: [Truck, 'blue'],
  marketing: [Megaphone, 'pink'],
  investment: [TrendingUp, 'green'],
  investor_support: [HandCoins, 'purple'],
  other_income: [Banknote, 'green'],
  uzum_income: [ShoppingBasket, 'purple'],
  yandex_income: [Truck, 'amber'],
  catering_income: [UtensilsCrossed, 'green'],
  __bank_fees__: [Percent, 'red'],
  __other__: [CircleEllipsis, 'gray'],
}
export function categoryVisual(key) {
  const [icon, tone] = CATEGORY_VISUALS[key] || [Receipt, 'gray']
  return { icon, tone }
}

export function IconChip({ icon: Icon, tone = 'gray', small = false, className = '' }) {
  return (
    <span aria-hidden="true" className={`ws-icon-chip ${small ? 'ws-icon-chip-sm' : ''} ${className}`} style={{ '--chip': CHIP_COLORS[tone] || CHIP_COLORS.gray }}>
      <Icon size={small ? 14 : 16} />
    </span>
  )
}

export const HelpContext = createContext(null)

export function HelpButton({ topic, title }) {
  const help = useContext(HelpContext)
  if (!help || !topic) return null
  return (
    <button
      type="button"
      onClick={() => help.open(topic, title)}
      aria-label={`${help.label}: ${title}`}
      className="relative inline-flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full text-[#68655f] transition-colors after:absolute after:-inset-2 after:content-[''] hover:bg-[#efece9] hover:text-[#22201d] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff5a00]/40"
    >
      <HelpCircle size={16} aria-hidden="true" />
    </button>
  )
}

export function HelpDialog({ title, text, closeLabel, onClose }) {
  return (
    <WorkspaceDialog
      title={title}
      onClose={onClose}
      closeLabel={closeLabel}
      variant="sheet"
      size="md"
      footer={<button type="button" onClick={onClose} className="ws-btn ws-btn-outline">{closeLabel}</button>}
    >
      <p className="text-[15px] leading-relaxed text-[#22201d]">{text}</p>
    </WorkspaceDialog>
  )
}

// An amount inside a sentence: the label may wrap, the figure and its unit never split.
export function Money({ value }) {
  return <span className="whitespace-nowrap tabular-nums">{formatCurrency(value)}</span>
}

// Percent values arrive already rounded to one decimal by src/lib/accountingAnalysis.js; null means "not known".
export function formatPct(value, lang) {
  return value == null ? '—' : formatPercent(value, lang)
}

function shareOf(amount, total) {
  return total > 0 ? Math.round((amount / total) * 1000) / 10 : 0
}

export function SectionHeading({ id, title, description }) {
  return (
    <div className="mb-4">
      <h2 id={id} className="ws-display">{title}</h2>
      <p className="ws-muted mt-1">{description}</p>
    </div>
  )
}

export function ChartCard({ title, description, children, className = '', help = null }) {
  return (
    <section className={`ws-panel flex flex-col ${className}`}>
      <div className="flex items-start justify-between gap-2">
        <h3 className="ws-heading">{title}</h3>
        <HelpButton topic={help} title={title} />
      </div>
      <p className="ws-caption mt-0.5">{description}</p>
      <div className="mt-4 min-h-0 flex-1">{children}</div>
    </section>
  )
}

export function ChangeBadge({ change, goodWhenUp, label, lang }) {
  if (change == null || change === 0) return <span className="ws-caption">— {label}</span>
  const up = change > 0
  const good = up === goodWhenUp
  const Icon = up ? ArrowUpRight : ArrowDownRight
  return (
    <span className="ws-caption inline-flex flex-wrap items-center gap-1">
      <span className={`ws-badge ${good ? 'ws-tone-positive' : 'ws-tone-negative'}`}>
        <Icon size={12} />{formatPct(Math.abs(change), lang)}
      </span>
      {label}
    </span>
  )
}

function LabelWithHelp({ label, help, as: Tag = 'p' }) {
  return (
    <Tag className="ws-caption flex items-center gap-0.5">
      <span className="min-w-0">{label}</span>
      {help && <span className="-my-1.5"><HelpButton topic={help} title={label} /></span>}
    </Tag>
  )
}

export function TotalTile({ label, value, change, goodWhenUp, vsLabel, tone, help = null, lang, loading = false, detail = null }) {
  const tones = { green: 'text-[#1d7a52]', orange: 'text-[#bf4300]', blue: 'text-[#22201d]', red: 'text-[#c4262c]' }
  return (
    <div className="ws-panel">
      <LabelWithHelp label={label} help={help} />
      <div className={`mt-1 whitespace-nowrap text-[clamp(20px,1.7vw,24px)] font-semibold leading-tight tracking-[-.02em] tabular-nums ${tones[tone] || tones.blue}`}>{loading ? <Shimmer className="h-7 w-44" /> : <RollingText text={formatCurrency(value)} />}</div>
      <div className="mt-2">{detail || <ChangeBadge lang={lang} change={change} goodWhenUp={goodWhenUp} label={vsLabel} />}</div>
    </div>
  )
}

export function Indicator({ icon: Icon, label, value, sub, meter = null, tone = 'orange', help = null }) {
  const barColors = { green: 'bg-[#1d7a52]', orange: 'bg-[#ff5a00]', blue: 'bg-[#2a78d6]', red: 'bg-[#c4262c]', teal: 'bg-[#1baf7a]', purple: 'bg-[#4a3aa7]' }
  const width = meter == null ? null : Math.max(0, Math.min(100, meter))
  return (
    <div className="ws-panel flex h-full flex-col">
      <div className="flex items-start justify-between gap-2">
        <LabelWithHelp label={label} help={help} />
        <IconChip icon={Icon} tone={tone} />
      </div>
      <p className="mt-1 whitespace-nowrap text-lg font-semibold leading-tight tracking-[-.01em] text-[#22201d] tabular-nums">{value}</p>
      {width != null && (
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#efece9]" aria-hidden="true">
          <div className={`h-full rounded-full ${barColors[tone] || barColors.orange}`} style={{ width: `${width}%` }} />
        </div>
      )}
      <p className="ws-caption mt-auto pt-2 leading-snug">{sub}</p>
    </div>
  )
}

export function fillText(template, values) {
  return Object.entries(values).reduce((text, [key, value]) => text.replace(`{${key}}`, value), template)
}

// Growth figures read at a glance: green when up, red when down.
export function trendTone(value) {
  if (value == null || value === 0 || Number.isNaN(value)) return 'text-[#22201d]'
  return value > 0 ? 'text-[#1d7a52]' : 'text-[#c4262c]'
}

export function signedPct(value, lang) {
  return value == null ? '—' : `${value > 0 ? '+' : value < 0 ? '−' : ''}${formatPct(Math.abs(value), lang)}`
}

const SPARK_TONES = { positive: 'text-[#1d7a52]', negative: 'text-[#c4262c]' }

function Sparkline({ values, tone = 'positive', highlightLast = false }) {
  const id = useId().replace(/:/g, '')
  const points = values.filter(value => Number.isFinite(value))
  if (points.length < 2) return null
  const max = Math.max(...points, 1)
  const min = Math.min(...points, 0)
  const x = index => (index / (points.length - 1)) * 100
  const y = value => 30 - ((value - min) / (max - min || 1)) * 27
  const line = smoothPath(points.map((value, index) => ({ x: x(index), y: y(value) })))
  return (
    <svg viewBox="0 0 100 32" preserveAspectRatio="none" className={`mt-3 h-8 w-full overflow-visible ${SPARK_TONES[tone] || SPARK_TONES.positive}`} aria-hidden="true">
      <ChartGradient id={`spark-${id}`} color="currentColor" opacity={0.18} />
      <path d={`${line}L100,32L0,32Z`} style={{ fill: `url(#spark-${id})` }} />
      <path d={line} fill="none" className="stroke-current" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" strokeLinecap="round" />
      {highlightLast && <circle cx={x(points.length - 1)} cy={y(points.at(-1))} r={2.5} className="fill-current" vectorEffect="non-scaling-stroke" />}
    </svg>
  )
}

export function GrowthTile({ label, value, valueTone, sub, change, changeLabel, spark, sparkTone, help = null, lang }) {
  return (
    <div className="ws-panel flex h-full flex-col">
      <LabelWithHelp label={label} help={help} />
      <p className={`mt-1 whitespace-nowrap text-[clamp(20px,1.7vw,24px)] font-semibold leading-tight tracking-[-.02em] tabular-nums ${valueTone || 'text-[#22201d]'}`}><RollingValue value={value} /></p>
      {changeLabel != null && <div className="mt-2"><ChangeBadge lang={lang} change={change} goodWhenUp label={changeLabel} /></div>}
      {sub && <p className="ws-caption mt-1 leading-snug">{sub}</p>}
      <div className="mt-auto">{spark && <Sparkline values={spark} tone={sparkTone} highlightLast />}</div>
    </div>
  )
}

export function StatCell({ label, value, sub, tone, help = null }) {
  return (
    <div className="min-w-0">
      <LabelWithHelp as="dt" label={label} help={help} />
      <dd className={`mt-0.5 text-base font-semibold leading-tight tabular-nums ${tone || 'text-[#22201d]'}`}>{value}</dd>
      {sub && <dd className="ws-caption mt-0.5 leading-snug">{sub}</dd>}
    </div>
  )
}

export function Segmented({ label, options, value, onChange }) {
  return (
    <div className="ws-segmented" role="group" aria-label={label}>
      {options.map(option => (
        <button key={option.value} type="button" aria-pressed={value === option.value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  )
}

// Chart-shaped placeholder while the trend buckets load (never a spinner for data).
const TREND_SHIMMER_BARS = ['h-[45%]', 'h-[70%]', 'h-[55%]', 'h-[85%]', 'h-[60%]', 'h-[75%]', 'h-[40%]', 'h-[65%]']

export function TrendShimmer({ label }) {
  return (
    <div role="status" aria-busy="true" className="flex h-[300px] items-end gap-2">
      <span className="sr-only">{label}</span>
      {TREND_SHIMMER_BARS.map((height, index) => <Shimmer key={index} className={`min-w-0 flex-1 rounded-t ${height}`} />)}
    </div>
  )
}

// Same layout rules as the personal-finance Reports Sankey: real pixels (no viewBox scaling), a height that grows with
// the node count, node heights proportional to amounts, and side margins sized to the longest label so nothing is cut off.
export function DonutChart({ categories, colors, total, totalLabel, emptyLabel, labelFor, onSelect, lang }) {
  const [hovered, setHovered] = useState(null)
  if (!total) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{emptyLabel}</p>

  const size = 200
  const radius = 80
  const stroke = 30
  const circumference = 2 * Math.PI * radius
  const gapLength = categories.length > 1 ? 2 : 0
  let offset = 0
  const active = categories.find(category => category.key === hovered)

  return (
    <div className="flex h-full flex-col items-center justify-center gap-5 xl:flex-row">
      <svg viewBox={`0 0 ${size} ${size}`} className="h-48 w-48 flex-shrink-0" role="img" aria-label={totalLabel}>
        <g transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          {categories.map(category => {
            const length = (category.amount / total) * circumference
            const segment = (
              <circle
                key={category.key}
                cx={size / 2}
                cy={size / 2}
                r={radius}
                fill="none"
                stroke={colors[category.key]}
                strokeWidth={hovered === category.key ? stroke + 6 : stroke}
                strokeDasharray={`${Math.max(0.5, length - gapLength)} ${circumference}`}
                strokeDashoffset={-offset}
                opacity={hovered && hovered !== category.key ? 0.35 : 1}
                className={category.isOther ? '' : 'cursor-pointer'}
                onMouseEnter={() => setHovered(category.key)}
                onMouseLeave={() => setHovered(null)}
                onClick={() => onSelect(category.key)}
              >
                <title>{`${labelFor(category.key)}: ${formatCurrency(category.amount)}`}</title>
              </circle>
            )
            offset += length
            return segment
          })}
        </g>
        <text x={size / 2} y={size / 2 - 6} textAnchor="middle" className="fill-current text-[#68655f] text-xs font-medium">
          {active ? labelFor(active.key).slice(0, 22) : totalLabel}
        </text>
        <text x={size / 2} y={size / 2 + 14} textAnchor="middle" className="fill-current text-[#22201d] text-[17px] font-semibold">
          {formatCompactCurrency(active ? active.amount : total, lang)}
        </text>
      </svg>
      <ul className="w-full min-w-0 space-y-1">
        {categories.map(category => (
          <li key={category.key}>
            <button
              type="button"
              disabled={category.isOther}
              onClick={() => onSelect(category.key)}
              onMouseEnter={() => setHovered(category.key)}
              onMouseLeave={() => setHovered(null)}
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors disabled:cursor-default ${hovered === category.key ? 'bg-orange-50' : 'hover:bg-orange-50'}`}
            >
              <span className="h-2.5 w-2.5 flex-shrink-0 rounded-sm" style={{ backgroundColor: colors[category.key] }} />
              <span className="min-w-0 flex-1 truncate text-sm font-medium text-[#22201d]">{labelFor(category.key)}</span>
              <span className="text-xs font-medium text-[#68655f] tabular-nums">{formatPct(shareOf(category.amount, total), lang)}</span>
              <span className="w-24 whitespace-nowrap text-right text-sm font-semibold text-[#22201d] tabular-nums">{formatCompactCurrency(category.amount, lang)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function CategoryComparison({ rows, labelFor, l, lang }) {
  if (!rows.length) return <p className="py-10 text-center text-sm font-medium text-[#68655f]">{l.empty}</p>
  const max = Math.max(...rows.map(row => Math.max(row.current, row.previous)), 1)
  // Largest categories first; the full list scrolls inside the card.
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[#68655f]">
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-[#ff5a00]" />{l.current}</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2 w-4 rounded-sm bg-[#D1D5DB]" />{l.previous}</span>
      </div>
      <div data-comparison-scroll="true" className="max-h-[340px] space-y-3 overflow-y-auto overscroll-contain pr-2 [scrollbar-gutter:stable]">
      {rows.map(row => {
        const up = row.change > 0
        const badgeClass = row.change === 0 ? '' : up ? 'ws-tone-negative' : 'ws-tone-positive'
        const Icon = up ? ArrowUpRight : ArrowDownRight
        return (
          <div key={row.key} title={`${l.current}: ${formatCurrency(row.current)} · ${l.previous}: ${formatCurrency(row.previous)}`}>
            <div className="mb-1 flex items-center justify-between gap-2">
              <span className="min-w-0 truncate text-sm font-medium text-[#22201d]">{labelFor(row.key)}</span>
              <span className={`ws-badge flex-shrink-0 tabular-nums ${badgeClass}`}>
                {row.change !== 0 && <Icon size={11} />}
                {row.changePct == null ? l.newItem : formatPct(Math.abs(row.changePct), lang)}
                <span className="ml-1 font-semibold">{row.change > 0 ? '+' : row.change < 0 ? '−' : ''}{formatCompactCurrency(Math.abs(row.change), lang)}</span>
              </span>
            </div>
            <div className="space-y-0.5">
              <div className="h-2 rounded-r bg-[#ff5a00]" style={{ width: `${Math.max(0.5, (row.current / max) * 100)}%` }} />
              <div className="h-2 rounded-r bg-[#D1D5DB]" style={{ width: `${Math.max(0.5, (row.previous / max) * 100)}%` }} />
            </div>
          </div>
        )
      })}
      </div>
    </div>
  )
}
