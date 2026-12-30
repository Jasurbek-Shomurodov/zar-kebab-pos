import React from 'react'
import { CARRY_LABELS, formatSignedCurrency, getCarriedLeft, periodTakesCarry } from '../lib/monthCarry'
import { Shimmer } from './PageShimmer'

// What earlier months passed on, and the period's own result together with it.
// `carry` comes from useCarryMonths. Nothing shows when the period has no carry.
export default function CarryLines({ carry, dateFrom, own, withInvestor = false, lang }) {
  const l = CARRY_LABELS[lang] || CARRY_LABELS.en
  if (carry.status === 'off' || !periodTakesCarry(dateFrom)) return null
  if (carry.status === 'loading' && !carry.months) return <Shimmer className="mt-3 h-10 w-full" />
  const carriedIn = getCarriedLeft(carry.months, dateFrom, { withInvestor })
  if (carry.status === 'error') return <p className="ws-caption mt-3">{l.failed}</p>
  if (carriedIn == null) return null
  const total = own + carriedIn
  return (
    <div className="mt-3 border-t border-[#efece9] pt-3 text-[13px]">
      <dl className="space-y-1">
        <div className="flex flex-wrap justify-between gap-x-3"><dt className="text-[#68655f]">{l.from}</dt><dd className="whitespace-nowrap tabular-nums">{formatSignedCurrency(carriedIn)}</dd></div>
        <div className="flex flex-wrap justify-between gap-x-3 font-semibold"><dt>{l.total}</dt><dd className={`whitespace-nowrap tabular-nums ${total < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'}`}>{formatSignedCurrency(total)}</dd></div>
      </dl>
      {!withInvestor && <p className="ws-caption mt-1">{l.noInvestor}</p>}
    </div>
  )
}
