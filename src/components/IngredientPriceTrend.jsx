import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, TrendingDown, TrendingUp } from 'lucide-react'
import { Shimmer } from './PageShimmer'
import { CHART, ChartDot, ChartGrid, ChartTooltip, useElementWidth } from './charts/ChartKit'
import { labelStride, niceTicks, smoothPath } from '../lib/chartScale'
import { supabase } from '../lib/supabase'
import { todayBazaarDate } from '../lib/bazaar'
import { formatLongDate } from '../lib/dateFormat'
import { formatPercent } from '../lib/formatCurrency'
import { watchPageReturn } from '../lib/pageReturn'
import { buildIngredientPriceIndex, ingredientPriceTrend, ingredientPriceTrendWithoutTopMover } from '../lib/ingredientPriceIndex'

const COPY = {
  en: {
    title: 'Ingredient prices overall', period: 'Period', all: 'All', month: '30 days', quarter: '90 days',
    dearer: (percent, date) => `If you bought the same products as usual, they would cost ${percent} more than on ${date}.`,
    cheaper: (percent, date) => `If you bought the same products as usual, they would cost ${percent} less than on ${date}.`,
    same: date => `If you bought the same products as usual, they would cost about the same as on ${date}.`,
    without: (name, percent) => `Without “${name}”: ${percent}.`,
    note: 'From Daily Bazaar prices. The more you spend on a product, the more it counts. Household supplies, prices that look mistyped and jumps of more than 2.5 times (a different package) are left out.',
    up: 'Pushed the total up', down: 'Pushed the total down', ownPrice: percent => `its price ${percent}`, none: 'None',
    change: 'Change', failed: 'Could not load the price graph.', retry: 'Try again', empty: 'Not enough Daily Bazaar purchases yet to compare prices.',
  },
  ru: {
    title: 'Цены на ингредиенты в целом', period: 'Период', all: 'Всё', month: '30 дней', quarter: '90 дней',
    dearer: (percent, date) => `Если покупать те же продукты, что обычно, они стоили бы на ${percent} дороже, чем ${date}.`,
    cheaper: (percent, date) => `Если покупать те же продукты, что обычно, они стоили бы на ${percent} дешевле, чем ${date}.`,
    same: date => `Если покупать те же продукты, что обычно, они стоили бы примерно столько же, сколько ${date}.`,
    without: (name, percent) => `Без «${name}»: ${percent}.`,
    note: 'По ценам ежедневного базара. Чем больше вы тратите на продукт, тем сильнее он влияет. Хозтовары, цены, похожие на опечатку, и скачки больше чем в 2,5 раза (другая упаковка) не учитываются.',
    up: 'Подняли общую цену', down: 'Снизили общую цену', ownPrice: percent => `его цена ${percent}`, none: 'Нет',
    change: 'Изменение', failed: 'Не удалось загрузить график цен.', retry: 'Повторить', empty: 'Пока мало закупок на базаре, чтобы сравнить цены.',
  },
  uz: {
    title: 'Masalliqlar narxi umuman', period: 'Davr', all: 'Hammasi', month: '30 kun', quarter: '90 kun',
    dearer: (percent, date) => `Odatdagi mahsulotlarni olsangiz, ular ${date} kunidagidan ${percent} qimmatroq turadi.`,
    cheaper: (percent, date) => `Odatdagi mahsulotlarni olsangiz, ular ${date} kunidagidan ${percent} arzonroq turadi.`,
    same: date => `Odatdagi mahsulotlarni olsangiz, ular ${date} kunidagi bilan deyarli bir xil turadi.`,
    without: (name, percent) => `“${name}” hisobga olinmasa: ${percent}.`,
    note: 'Kunlik bozor narxlari bo‘yicha. Mahsulotga qancha ko‘p pul ketsa, u shuncha ko‘p ta’sir qiladi. Xo‘jalik mollari, xato yozilganga o‘xshagan narxlar va 2,5 baravardan katta sakrashlar (boshqa qadoq) hisobga olinmaydi.',
    up: 'Umumiy narxni oshirdi', down: 'Umumiy narxni tushirdi', ownPrice: percent => `narxi ${percent}`, none: 'Yo‘q',
    change: 'O‘zgarish', failed: 'Narxlar grafigi yuklanmadi.', retry: 'Qayta urinish', empty: 'Narxlarni solishtirish uchun bozor xaridlari hali yetarli emas.',
  },
}

const PERIODS = [['month', 30], ['quarter', 90], ['all', null]]
const LINE_COLOR = 'var(--ws-primary)'
const LOAD_TIMEOUT_MS = 20_000

// formatPercent takes percent units; the sign says which way.
const signedPercent = (ratio, lang) => {
  const text = formatPercent(ratio * 100, lang)
  return ratio > 0 && !text.startsWith('0%') ? `+${text}` : text
}

function PriceLine({ points, label, l, lang }) {
  const [wrapRef, width] = useElementWidth()
  const [active, setActive] = useState(null)
  const height = CHART.height.compact
  const values = points.map(point => point.change * 100)
  const scale = niceTicks(Math.min(...values), Math.max(...values), 4)
  const formatTick = tick => signedPercent(tick / 100, lang)
  const pad = { top: 12, right: 12, bottom: 30, left: Math.max(44, Math.max(...scale.ticks.map(tick => formatTick(tick).length)) * CHART.tickCharWidth + 20) }
  const plotW = Math.max(0, width - pad.left - pad.right)
  const plotH = height - pad.top - pad.bottom
  const x = index => pad.left + (index / Math.max(1, points.length - 1)) * plotW
  const y = value => pad.top + ((scale.max - value) / (scale.max - scale.min || 1)) * plotH
  const stride = labelStride(points.length, plotW, 96)
  const indexAt = event => {
    const box = event.currentTarget.getBoundingClientRect()
    const index = Math.round(((event.clientX - box.left - pad.left) / (plotW || 1)) * (points.length - 1))
    return Math.max(0, Math.min(points.length - 1, index))
  }
  // A shorter period can arrive while a later point is still marked.
  const shown = active != null && active < points.length ? active : null
  return (
    <div ref={wrapRef} className="ws-chart relative w-full" style={{ height }}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          className="block touch-pan-y"
          role="img"
          aria-label={label}
          onPointerMove={event => setActive(indexAt(event))}
          onPointerDown={event => setActive(indexAt(event))}
          onPointerLeave={event => { if (event.pointerType === 'mouse') setActive(null) }}
        >
          <ChartGrid ticks={scale.ticks} y={y} left={pad.left} right={width - pad.right} format={formatTick} />
          {/* Half a step in from the edges, so the first and last dates are not cut. */}
          {points.map((point, index) => (index % stride === Math.floor(stride / 2) ? (
            <text key={point.date} x={x(index)} y={height - 10} textAnchor="middle" className="ws-chart-tick">{formatLongDate(point.date, lang, '', { includeYear: false })}</text>
          ) : null))}
          {shown != null && <line x1={x(shown)} x2={x(shown)} y1={pad.top} y2={pad.top + plotH} className="ws-chart-baseline" strokeDasharray={CHART.gridDash} />}
          <g className="ws-chart-fade">
            <path d={smoothPath(values.map((value, index) => ({ x: x(index), y: y(value) })))} fill="none" style={{ stroke: LINE_COLOR }} strokeWidth={CHART.leadLineWidth} strokeLinecap="round" strokeLinejoin="round" />
          </g>
          {shown != null && <ChartDot cx={x(shown)} cy={y(values[shown])} color={LINE_COLOR} />}
        </svg>
      )}
      {shown != null && (
        <ChartTooltip
          x={x(shown)}
          width={width}
          title={formatLongDate(points[shown].date, lang)}
          rows={[{ key: 'change', label: l.change, color: LINE_COLOR, kind: 'line', value: signedPercent(points[shown].change, lang) }]}
        />
      )}
    </div>
  )
}

function Movers({ title, rows, tone, l, lang }) {
  return (
    <div className="min-w-0 rounded-xl bg-[--ws-muted] p-4">
      <p className="ws-caption font-medium">{title}</p>
      {rows.length ? (
        <ul className="mt-2 space-y-2">
          {rows.map(row => (
            <li key={row.key} className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0"><span className="font-medium">{row.name}</span> <span className="ws-caption">({l.ownPrice(signedPercent(row.priceChange, lang))})</span></span>
              <span className="whitespace-nowrap font-semibold tabular-nums" style={{ color: `var(--ws-${tone})` }}>{signedPercent(row.effect, lang)}</span>
            </li>
          ))}
        </ul>
      ) : <p className="ws-caption mt-2">{l.none}</p>}
    </div>
  )
}

// Whether ingredient prices overall go up or down, above the ingredient list.
// It loads by itself: the list never waits for it and a failure stays in here.
export default function IngredientPriceTrend({ lang = 'ru' }) {
  const l = COPY[lang] || COPY.en
  const [history, setHistory] = useState(null)
  const [failed, setFailed] = useState(false)
  const [period, setPeriod] = useState('all')
  const requestRef = useRef(0)

  // silent: refresh behind the visible graph; a failure keeps what is shown.
  const load = useCallback(async ({ silent = false } = {}) => {
    requestRef.current += 1
    const request = requestRef.current
    if (!silent) setFailed(false)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), LOAD_TIMEOUT_MS)
    try {
      const { data, error } = await supabase.rpc('get_ingredient_price_history').abortSignal(controller.signal)
      if (error) throw error
      if (request !== requestRef.current) return
      setHistory({ ingredients: data || [], today: todayBazaarDate() })
      setFailed(false)
    } catch (loadError) {
      if (request !== requestRef.current) return
      console.error('Ingredient price graph failed to load', loadError)
      setFailed(true)
    } finally {
      clearTimeout(timeout)
    }
  }, [])
  useEffect(() => {
    load()
    return () => { requestRef.current += 1 }
  }, [load])
  useEffect(() => watchPageReturn(() => { load({ silent: true }) }), [load])

  const series = useMemo(() => (history ? buildIngredientPriceIndex(history.ingredients, history.today) : []), [history])
  const days = PERIODS.find(([key]) => key === period)[1]
  const trend = useMemo(() => ingredientPriceTrend(series, { days }), [series, days])
  const without = useMemo(() => (trend ? ingredientPriceTrendWithoutTopMover(history.ingredients, history.today, trend, { days }) : null), [history, trend, days])

  let body
  if (!history && failed) {
    body = (
      <div role="alert" className="ws-notice ws-tone-negative flex flex-wrap items-center justify-between gap-3">
        <span>{l.failed}</span>
        <button type="button" onClick={() => load()} className="ws-btn ws-btn-sm ws-btn-outline"><RefreshCw size={15} aria-hidden="true" />{l.retry}</button>
      </div>
    )
  } else if (!history) {
    body = (
      <div aria-busy="true">
        <Shimmer className="h-8 w-28 rounded-lg" />
        <Shimmer className="mt-2 h-5 w-full max-w-xl rounded-lg" />
        <Shimmer className="mt-4 h-[220px] w-full rounded-xl" />
        <div className="mt-4 grid gap-3 sm:grid-cols-2"><Shimmer className="h-32 rounded-xl" /><Shimmer className="h-32 rounded-xl" /></div>
      </div>
    )
  } else if (!trend) {
    body = <p className="ws-caption">{l.empty}</p>
  } else {
    const rounded = Math.round(trend.change * 1000)
    const percent = formatPercent(Math.abs(trend.change) * 100, lang)
    const from = formatLongDate(trend.from, lang)
    const sentence = rounded === 0 ? l.same(from) : rounded > 0 ? l.dearer(percent, from) : l.cheaper(percent, from)
    const Icon = rounded > 0 ? TrendingUp : TrendingDown
    body = (
      <>
        <p className="ws-display flex items-center gap-2 tabular-nums">{signedPercent(trend.change, lang)}{rounded !== 0 && <Icon size={22} aria-hidden="true" style={{ color: rounded > 0 ? 'var(--ws-negative)' : 'var(--ws-positive)' }} />}</p>
        <p className="mt-1 text-sm">{sentence}{without && <> <strong className="font-semibold">{l.without(without.name, signedPercent(without.change, lang))}</strong></>}</p>
        <p className="ws-caption mt-1">{l.note}</p>
        <div className="mt-4"><PriceLine points={trend.points} label={`${l.title}. ${sentence}`} l={l} lang={lang} /></div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <Movers title={l.up} rows={trend.up} tone="negative" l={l} lang={lang} />
          <Movers title={l.down} rows={trend.down} tone="positive" l={l} lang={lang} />
        </div>
      </>
    )
  }

  return (
    <section className="ws-panel" aria-label={l.title}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="ws-heading">{l.title}</h2>
        <div className="ws-segmented" role="group" aria-label={l.period}>
          {PERIODS.map(([key]) => <button key={key} type="button" aria-pressed={period === key} onClick={() => setPeriod(key)}>{l[key]}</button>)}
        </div>
      </div>
      {body}
    </section>
  )
}
