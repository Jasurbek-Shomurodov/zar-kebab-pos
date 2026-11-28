// Reports: category, hour, payment method, order type and waiter breakdowns.
import { useMemo } from 'react'
import { getCategoryName } from '../../lib/i18n'
import { formatCurrency } from '../../lib/formatCurrency'
import { Tag } from 'lucide-react'
import { ORDER_TYPE_KEYS, ORDER_TYPE_LABELS } from '../../lib/orderTypes'
import { RollingValue } from '../RollingNumber'
import BarChart from '../charts/BarChart'
import { ChartLegend } from '../charts/ChartKit'
import { HOUR_REST_COLOR, PAY_CFG, ProgressBar, EmptyState } from './reportPrimitives'

export function ByCategoryTab({ categoryRows, categories, lang }) {
  const data = useMemo(() => {
    const totalRev = (categoryRows || []).reduce((sum, r) => sum + (Number(r.revenue) || 0), 0)
    return (categoryRows || []).map(r => {
      const cat = r.category_id ? categories.find(c => c.id === r.category_id) : null
      const revenue = Number(r.revenue) || 0
      return {
        label: cat ? getCategoryName(cat, lang) : 'Uncategorized',
        image: cat?.image_url || null,
        revenue,
        qty: Number(r.qty) || 0,
        pct: totalRev > 0 ? Math.round(revenue / totalRev * 100) : 0,
      }
    }).sort((a, b) => b.revenue - a.revenue)
  }, [categoryRows, categories, lang])

  if (data.length === 0) return <EmptyState lang={lang} />

  const maxRev = data[0]?.revenue || 1
  return (
    <div className="ws-panel ws-panel-flush">
      {data.map((d, i) => (
        <div key={i} className="ws-row flex items-center gap-4 px-5 py-4">
          <span className={`w-7 h-7 rounded-full text-xs font-semibold tabular-nums flex items-center justify-center flex-shrink-0 ${
            i === 0 ? 'bg-[#ff5a00] text-white' : i === 1 ? 'bg-[#fff1e8] text-[#ff5a00]' : 'bg-[#efece9] text-[#68655f]'
          }`}>{i + 1}</span>

          <div className="w-10 h-10 rounded-[10px] overflow-hidden bg-[#efece9] border border-[#e4e1de] flex-shrink-0">
            {d.image ? (
              <img src={d.image} alt="" className="w-full h-full object-cover" />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <Tag size={12} className="text-[#a8a49e]" />
              </div>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between mb-1">
              <p className="font-medium text-sm text-[#22201d]">{d.label}</p>
              <div className="flex items-center gap-3">
                <span className="ws-caption tabular-nums">{d.qty} {lang === 'uz' ? 'dona' : lang === 'ru' ? 'шт.' : 'items'} · {d.pct}%</span>
                <span className="font-semibold tabular-nums text-sm text-[#22201d]"><RollingValue value={formatCurrency(d.revenue)} /></span>
              </div>
            </div>
            <ProgressBar pct={Math.round(d.revenue / maxRev * 100)} />
          </div>
        </div>
      ))}
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 3 — SALES BY HOUR
// ─────────────────────────────────────────────────────────────────────────────

export function ByHourTab({ hourlyRows, lang }) {
  const { hours, peakIdx } = useMemo(() => {
    const hrs = Array.from({ length: 24 }, (_, h) => ({ hour: h, revenue: 0, count: 0 }))
    for (const r of hourlyRows || []) {
      const h = Number(r.hour)
      if (h >= 0 && h < 24) { hrs[h].revenue = Number(r.revenue) || 0; hrs[h].count = Number(r.orders) || 0 }
    }
    const peakIdx = hrs.reduce((best, h, i) => h.revenue > hrs[best].revenue ? i : best, 0)
    return { hours: hrs, peakIdx }
  }, [hourlyRows])

  const activeHours = hours.filter(h => h.count > 0)
  if (activeHours.length === 0) return <EmptyState lang={lang} />

  const peak   = hours[peakIdx]
  // The trading day only: from the first to the last hour that sold.
  const firstHour = activeHours[0].hour
  const lastHour = activeHours[activeHours.length - 1].hour
  const chartHours = hours.slice(firstHour, lastHour + 1)

  return (
    <div>
      {/* Peak summary cards */}
      <div className="mb-5 grid grid-cols-1 gap-4 min-[420px]:grid-cols-3">
        {[
          { label: lang === 'ru' ? 'Пиковый час' : lang === 'uz' ? 'Eng faol soat' : 'Peak hour',
            value: `${String(peak.hour).padStart(2, '0')}:00` },
          { label: lang === 'ru' ? 'Доход за пиковый час' : lang === 'uz' ? 'Eng ko\'p daromad' : 'Peak revenue',
            value: formatCurrency(peak.revenue) },
          { label: lang === 'ru' ? 'Заказов в пик' : lang === 'uz' ? 'Buyurtmalar' : 'Peak orders',
            value: peak.count },
        ].map(({ label, value }) => (
          <div key={label} className="ws-panel">
            <p className="ws-caption mb-1">{label}</p>
            <p className="whitespace-nowrap text-xl font-semibold leading-tight tracking-[-.02em] tabular-nums text-[#22201d]">{value}</p>
          </div>
        ))}
      </div>

      {/* Hourly columns from the shared chart kit: the peak hour in brand orange. */}
      <div className="ws-panel">
        <ChartLegend
          label={lang === 'ru' ? 'Доход по часам' : lang === 'uz' ? 'Soatlik daromad' : 'Income by hour'}
          items={[
            { key: 'peak', label: lang === 'ru' ? 'Пиковый час' : lang === 'uz' ? 'Eng faol soat' : 'Peak hour', color: 'var(--ws-primary)' },
            { key: 'rest', label: lang === 'ru' ? 'Другие часы' : lang === 'uz' ? 'Boshqa soatlar' : 'Other hours', color: HOUR_REST_COLOR },
          ]}
        />
        <BarChart
          rows={chartHours}
          rowKey={h => h.hour}
          series={[{ key: 'rest', color: HOUR_REST_COLOR }, { key: 'peak', color: 'var(--ws-primary)' }]}
          stacked
          value={(h, key) => ((key === 'peak') === (h.hour === peakIdx) ? h.revenue : 0)}
          lang={lang}
          minSlot={18}
          xLabel={h => `${String(h.hour).padStart(2, '0')}:00`}
          rowLabel={h => `${String(h.hour).padStart(2, '0')}:00 · ${formatCurrency(h.revenue)}`}
          ariaLabel={lang === 'ru' ? 'Доход по часам' : lang === 'uz' ? 'Soatlik daromad' : 'Income by hour'}
          tooltip={h => ({
            title: `${String(h.hour).padStart(2, '0')}:00–${String((h.hour + 1) % 24).padStart(2, '0')}:00`,
            rows: [{ key: 'revenue', label: lang === 'ru' ? 'Доход' : lang === 'uz' ? 'Daromad' : 'Income', color: h.hour === peakIdx ? 'var(--ws-primary)' : HOUR_REST_COLOR, value: formatCurrency(h.revenue) }],
            footer: [{ key: 'orders', label: lang === 'ru' ? 'Заказов' : lang === 'uz' ? 'Buyurtmalar' : 'Orders', value: String(h.count) }],
          })}
        />
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 4 — PAYMENT METHODS
// ─────────────────────────────────────────────────────────────────────────────

export function PaymentMethodsTab({ paymentRows, lang }) {
  const { data, totalRevenue, loyaltyIncome } = useMemo(() => {
    const map = {}
    let totalPaymentValue = 0
    let cashIncome = 0
    let loyalty = 0
    for (const r of paymentRows || []) {
      const key = (r.method || '').toLowerCase()
      const m = PAY_CFG[key] ? key : 'unknown'
      const rev = Number(r.revenue) || 0
      if (!map[m]) map[m] = { method: m, revenue: 0, count: 0 }
      map[m].revenue += rev
      map[m].count += Number(r.rows_count) || 0
      totalPaymentValue += rev
      if (m === 'loyalty_card') loyalty += rev
      else cashIncome += rev
    }
    const rows = Object.values(map)
      .map(d => ({ ...d, pct: totalPaymentValue > 0 ? Math.round(d.revenue / totalPaymentValue * 100) : 0 }))
      .sort((a, b) => b.revenue - a.revenue)
    return { data: rows, totalRevenue: cashIncome, loyaltyIncome: loyalty }
  }, [paymentRows])

  if (data.length === 0) return <EmptyState lang={lang} />

  return (
    <div className="space-y-4">
      {/* Summary cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {data.map(d => {
          const cfg   = PAY_CFG[d.method] || PAY_CFG.unknown
          const { Icon } = cfg
          return (
            <div key={d.method} className="ws-panel">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="ws-caption">{cfg.label[lang] || cfg.label.en}</p>
                  <p className="mt-1 whitespace-nowrap text-xl font-semibold leading-tight tracking-[-.02em] tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(d.revenue)} /></p>
                </div>
                <span className="w-8 h-8 flex-shrink-0 rounded-full flex items-center justify-center bg-[#efece9] text-[#68655f]">
                  <Icon size={16} />
                </span>
              </div>
              <p className="ws-caption mt-1 tabular-nums">{d.count} {lang === 'uz' ? 'ta' : lang === 'ru' ? 'зак.' : 'orders'} · {d.pct}%</p>
              <ProgressBar pct={d.pct} color={cfg.bar} />
            </div>
          )
        })}
      </div>

      {/* Detailed breakdown */}
      <div className="ws-panel ws-panel-flush">
        <div className="px-5 py-4 border-b border-[#e4e1de]">
          <h2 className="ws-heading">{lang === 'uz' ? 'Tafsilot' : lang === 'ru' ? 'Детали' : 'Breakdown'}</h2>
        </div>
        {data.map(d => {
          const cfg = PAY_CFG[d.method] || PAY_CFG.unknown
          const { Icon } = cfg
          return (
            <div key={d.method} className="ws-row flex items-center gap-4 px-5 py-4">
              <span className="w-8 h-8 rounded-full flex items-center justify-center flex-shrink-0 bg-[#efece9] text-[#68655f]">
                <Icon size={16} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="flex justify-between mb-1">
                  <p className="font-medium text-sm text-[#22201d]">{cfg.label[lang] || cfg.label.en}</p>
                  <p className="font-semibold tabular-nums text-sm text-[#22201d]"><RollingValue value={formatCurrency(d.revenue)} /></p>
                </div>
                <ProgressBar pct={d.pct} color={cfg.bar} />
              </div>
              <div className="text-right flex-shrink-0 min-w-[60px]">
                <p className="text-[12px] font-semibold tabular-nums text-[#22201d]">{d.pct}%</p>
                <p className="ws-caption">{d.count} {lang === 'uz' ? 'ta' : lang === 'ru' ? 'зак.' : 'orders'}</p>
              </div>
            </div>
          )
        })}
        {/* Totals row */}
        <div className="flex items-start justify-between gap-4 px-5 py-4 bg-[#f6f5f3] border-t border-[#e4e1de]">
          <span className="font-semibold text-sm text-[#22201d]">
            {lang === 'uz' ? 'Daromad' : lang === 'ru' ? 'Доход' : 'Income'}
          </span>
          <span className="text-right">
            <span className="block font-semibold text-lg tracking-[-.02em] tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(totalRevenue)} /></span>
            <span className="ws-badge ws-tone-caution mt-1">
              {lang === 'uz' ? 'Loyallik daromadi' : lang === 'ru' ? 'Доход по лояльности' : 'Loyalty income'}: {formatCurrency(loyaltyIncome)}
            </span>
          </span>
        </div>
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 5 — ORDER TYPES
// ─────────────────────────────────────────────────────────────────────────────

export function OrderTypesTab({ typeRows, lang }) {
  const data = useMemo(() => {
    const totalRevenue = (typeRows || []).reduce((sum, r) => sum + (Number(r.revenue) || 0), 0)
    return ORDER_TYPE_KEYS.map(type => {
      const row = (typeRows || []).find(r => r.type === type)
      const revenue = Number(row?.revenue) || 0
      return {
        type,
        label: ORDER_TYPE_LABELS[type]?.[lang] || ORDER_TYPE_LABELS[type]?.en || type,
        orders: Number(row?.orders) || 0,
        revenue,
        items: Number(row?.items) || 0,
        pct: totalRevenue > 0 ? Math.round(revenue / totalRevenue * 100) : 0,
      }
    })
  }, [typeRows, lang])

  if ((typeRows || []).length === 0) return <EmptyState lang={lang} />

  const colors = {
    dine_in: '#ff5a00',
    take_away: '#2a6fdb',
    delivery: '#9a5a00',
    game_club: '#1d7a52',
  }
  const total = data.reduce((sum, row) => sum + row.revenue, 0)
  const maxRev = Math.max(...data.map(row => row.revenue), 1)

  return (
    <div className="space-y-4">
      <div className="grid gap-4 md:grid-cols-3">
        {data.map(row => (
          <div key={row.type} className="ws-panel">
            <div className="mb-1 flex items-center justify-between gap-3">
              <p className="ws-caption">{row.label}</p>
              <span className="ws-count">{row.pct}%</span>
            </div>
            <p className="whitespace-nowrap text-[clamp(20px,1.7vw,24px)] font-semibold leading-tight tracking-[-.02em] tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(row.revenue)} /></p>
            <p className="ws-caption mt-1 tabular-nums">
              {row.orders} {lang === 'uz' ? 'buyurtma' : lang === 'ru' ? 'заказов' : 'orders'} · {row.items} {lang === 'uz' ? 'dona' : lang === 'ru' ? 'поз.' : 'items'}
            </p>
            <ProgressBar pct={Math.round(row.revenue / maxRev * 100)} color={colors[row.type]} />
          </div>
        ))}
      </div>

      <div className="ws-panel ws-panel-flush">
        {data.map(row => (
          <div key={row.type} className="ws-row flex items-center gap-4 px-5 py-4">
            <span className="h-3 w-3 flex-shrink-0 rounded-full" style={{ background: colors[row.type] }} />
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center justify-between gap-3">
                <p className="text-sm font-medium text-[#22201d]">{row.label}</p>
                <p className="text-sm font-semibold tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(row.revenue)} /></p>
              </div>
              <ProgressBar pct={total > 0 ? row.pct : 0} color={colors[row.type]} />
            </div>
            <div className="min-w-[88px] text-right">
              <p className="text-[12px] font-semibold tabular-nums text-[#22201d]">{row.pct}%</p>
              <p className="ws-caption">{row.orders} {lang === 'ru' ? 'зак.' : lang === 'uz' ? 'brt.' : 'orders'}</p>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 6 — WAITER PERFORMANCE
// ─────────────────────────────────────────────────────────────────────────────

export function WaiterPerformanceTab({ waiterRows, lang }) {
  const data = useMemo(() => (
    (waiterRows || []).map(r => {
      const revenue = Number(r.revenue) || 0
      const orderCount = Number(r.orders) || 0
      return {
        name: r.name,
        revenue,
        orders: orderCount,
        items: Number(r.items) || 0,
        avg: orderCount > 0 ? Math.round(revenue / orderCount) : 0,
      }
    }).sort((a, b) => b.revenue - a.revenue)
  ), [waiterRows])

  if (data.length === 0) return <EmptyState lang={lang} />

  const maxRev = data[0]?.revenue || 1

  return (
    <div className="ws-panel ws-panel-flush w-full !overflow-x-auto">
    <div className="min-w-[640px]">
      {/* Header */}
      <div className="ws-table-head hidden md:grid grid-cols-[32px_1fr_80px_140px_140px_80px] gap-4 px-5 py-3">
        <span>#</span><span>{lang === 'uz' ? 'Ofitsiant' : lang === 'ru' ? 'Официант' : 'Waiter'}</span>
        <span className="text-center">{lang === 'uz' ? 'Brt.' : lang === 'ru' ? 'Зак.' : 'Orders'}</span>
        <span className="text-right">{lang === 'uz' ? 'Daromad' : lang === 'ru' ? 'Выручка' : 'Revenue'}</span>
        <span className="text-right">{lang === 'uz' ? "O'rtacha" : lang === 'ru' ? 'Ср. чек' : 'Avg order'}</span>
        <span className="text-center">{lang === 'uz' ? 'Dona' : lang === 'ru' ? 'Блюд' : 'Items'}</span>
      </div>

      {data.map((d, i) => (
        <div key={d.name} className="ws-row px-5 py-4">
          {/* Desktop row */}
          <div className="hidden md:grid grid-cols-[32px_1fr_80px_140px_140px_80px] gap-4 items-center">
            <span className={`w-7 h-7 rounded-full text-xs font-semibold tabular-nums flex items-center justify-center ${
              i === 0 ? 'bg-[#ff5a00] text-white' : i === 1 ? 'bg-[#fff1e8] text-[#ff5a00]' : 'bg-[#efece9] text-[#68655f]'
            }`}>{i + 1}</span>

            <div className="min-w-0">
              <div className="flex items-center gap-2.5 mb-1">
                <div className="w-8 h-8 rounded-full bg-[#efece9] flex items-center justify-center flex-shrink-0">
                  <span className="text-[#68655f] text-xs font-semibold">
                    {(d.name[0] || '?').toUpperCase()}
                  </span>
                </div>
                <p className="font-medium text-sm text-[#22201d] truncate">{d.name}</p>
              </div>
              <ProgressBar pct={Math.round(d.revenue / maxRev * 100)} />
            </div>

            <span className="text-center text-sm font-semibold tabular-nums text-[#22201d]"><RollingValue value={d.orders} /></span>
            <span className="text-right font-semibold tabular-nums text-sm text-[#22201d]"><RollingValue value={formatCurrency(d.revenue)} /></span>
            <span className="text-right text-sm tabular-nums text-[#68655f]"><RollingValue value={formatCurrency(d.avg)} /></span>
            <span className="text-center text-sm tabular-nums text-[#68655f]"><RollingValue value={d.items} /></span>
          </div>

          {/* Mobile card */}
          <div className="md:hidden">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className={`w-6 h-6 rounded-full text-xs font-semibold tabular-nums flex items-center justify-center ${
                  i === 0 ? 'bg-[#ff5a00] text-white' : 'bg-[#efece9] text-[#68655f]'
                }`}>{i + 1}</span>
                <p className="font-medium text-[14px] text-[#22201d]">{d.name}</p>
              </div>
              <p className="font-semibold tabular-nums text-[#22201d]"><RollingValue value={formatCurrency(d.revenue)} /></p>
            </div>
            <div className="ws-caption flex gap-4">
              <span>{d.orders} {lang === 'uz' ? 'brt.' : lang === 'ru' ? 'зак.' : 'orders'}</span>
              <span>{lang === 'uz' ? "o'rt." : lang === 'ru' ? 'ср.' : 'avg'} {formatCurrency(d.avg)}</span>
              <span>{d.items} {lang === 'uz' ? 'dona' : lang === 'ru' ? 'шт.' : 'items'}</span>
            </div>
            <ProgressBar pct={Math.round(d.revenue / maxRev * 100)} />
          </div>
        </div>
      ))}
    </div>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// TAB 6 — ORDER HISTORY
// ─────────────────────────────────────────────────────────────────────────────
