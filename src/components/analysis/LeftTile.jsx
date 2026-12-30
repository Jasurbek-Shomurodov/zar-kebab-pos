import React from 'react'
import { CARRY_LABELS, formatSignedCurrency, getCarriedLeft, periodTakesCarry } from '../../lib/monthCarry'
import { TotalTile } from './analysisPrimitives'

// "Left" together with what the months since September 2026 passed on, and one
// line with both parts. Without a carry it is the period's own result with the
// change badge, like the tiles beside it.
export default function LeftTile({ carry, dateFrom, own, change, l, lang }) {
  const labels = CARRY_LABELS[lang] || CARRY_LABELS.en
  const takesCarry = periodTakesCarry(dateFrom) && carry.status !== 'off'
  const carriedIn = takesCarry ? getCarriedLeft(carry.months, dateFrom, { withInvestor: true }) : null
  const value = own + (carriedIn || 0)
  let detail = null
  if (carriedIn != null) detail = <p className="ws-caption tabular-nums">{labels.own} {formatSignedCurrency(own)} · {labels.earlier} {formatSignedCurrency(carriedIn)}</p>
  else if (takesCarry && carry.status === 'error') detail = <p className="ws-caption">{labels.failed}</p>
  return (
    <TotalTile
      lang={lang}
      help="left"
      label={l.left}
      value={value}
      loading={takesCarry && carry.status === 'loading' && !carry.months}
      change={change}
      goodWhenUp
      vsLabel={l.vsPrevious}
      tone={value >= 0 ? 'blue' : 'red'}
      detail={detail}
    />
  )
}
