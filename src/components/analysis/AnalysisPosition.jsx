// Financial analysis › Overall › Where we stand today: money on hand, what is owed now
// and the investor money not paid back, as a ladder of differences. The math
// lives in src/lib/financialPosition.js; this file only draws it.
import { Banknote, ChevronRight, HandCoins, Home, Landmark, Receipt, Scale, Truck, Users, Wallet, Zap } from 'lucide-react'
import { Shimmer } from '../PageShimmer'
import { buildPositionSteps } from '../../lib/financialPosition'
import { formatCurrency } from '../../lib/formatCurrency'
import { HelpButton, IconChip, fillText } from './analysisPrimitives'
import { DebtsSection } from './AnalysisDebts'

const STEP_LABEL = {
  cash: 'posCash',
  salaryOwed: 'posSalaryOwed',
  rentDue: 'posRentDue',
  utilitiesDue: 'posUtilitiesDue',
  supplierDebts: 'posSupplierDebts',
  loanDebts: 'posLoanDebts',
  miscDebts: 'posMiscDebts',
  otherDebts: 'posOtherDebts',
  afterDebts: 'posAfterDebts',
  investor: 'posInvestor',
  position: 'posPosition',
}

// One icon and colour per line of the ladder, matching the same things elsewhere on the page.
const STEP_VISUAL = {
  cash: [Wallet, 'green'],
  salaryOwed: [Users, 'blue'],
  rentDue: [Home, 'purple'],
  utilitiesDue: [Zap, 'amber'],
  supplierDebts: [Truck, 'teal'],
  loanDebts: [Landmark, 'red'],
  miscDebts: [Receipt, 'gray'],
  otherDebts: [Receipt, 'gray'],
  afterDebts: [Scale, 'green'],
  investor: [HandCoins, 'purple'],
}

// A minus sign the report font draws, and "—" for a figure that did not load.
function signed(value) {
  if (value == null) return '—'
  return value < 0 ? `– ${formatCurrency(Math.abs(value))}` : formatCurrency(value)
}

function toneOf(value) {
  if (value == null) return 'text-[#22201d]'
  return value < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'
}

function PlusMinusBadge({ value, l }) {
  if (value == null || value === 0) return null
  return <span className={`ws-badge ${value < 0 ? 'ws-tone-negative' : 'ws-tone-positive'}`}>{value < 0 ? l.posInMinus : l.posInPlus}</span>
}

// With `onOpen` the whole tile is a button that opens the detail behind it.
function Tile({ label, value, sub, tone, badge, icon, chip, onOpen = null, openLabel = '' }) {
  const Box = onOpen ? 'button' : 'div'
  return (
    <Box
      {...(onOpen ? { type: 'button', onClick: onOpen, 'aria-haspopup': 'dialog', title: openLabel } : {})}
      className={`flex min-w-0 items-start justify-between gap-3 rounded-[10px] bg-[#f6f5f3] px-4 py-3 text-left ${onOpen ? 'transition-colors hover:bg-[#ebe8e5] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#cc4a00]' : ''}`}
    >
      <span className="min-w-0">
        <span className="ws-caption flex flex-wrap items-center gap-x-2 gap-y-1">{label}{badge}{onOpen && <ChevronRight size={14} className="flex-shrink-0" aria-hidden="true" />}</span>
        <span className={`mt-1 block whitespace-nowrap text-lg font-semibold leading-tight tracking-[-.01em] tabular-nums ${tone || 'text-[#22201d]'}`}>{value}</span>
        {sub && <span className="ws-caption mt-1 block leading-snug tabular-nums">{sub}</span>}
      </span>
      {icon && <IconChip icon={icon} tone={chip} />}
    </Box>
  )
}

function PositionShimmer({ label }) {
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
        {[0, 1, 2, 3].map(index => <Shimmer key={index} className="h-[74px] rounded-[10px]" />)}
      </div>
      <div className="mt-5 space-y-3">
        {[0, 1, 2, 3, 4, 5].map(index => (
          <div key={index} className="flex items-center gap-4">
            <Shimmer className="h-5 w-56 max-w-[45%] rounded-md" />
            <Shimmer className="h-2 min-w-0 flex-1 rounded-full" />
            <Shimmer className="h-5 w-28 rounded-md" />
          </div>
        ))}
      </div>
    </div>
  )
}

// Who the salary debt is owed to, folded away until asked for.
function SalaryPeople({ people, l }) {
  if (!people?.length) return null
  return (
    <details className="mt-3 rounded-[10px] bg-[#f6f5f3] px-4 py-3">
      <summary className="cursor-pointer text-sm font-semibold text-[#22201d]">
        {l.posPeopleTitle} <span className="ws-caption font-normal">{fillText(l.posPeopleCount, { n: people.length })}</span>
      </summary>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[460px] text-left text-sm">
          <thead className="ws-table-head">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">{l.posPeopleName}</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">{l.posPeopleArrears}</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">{l.posPeopleThisMonth}</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">{l.posPeopleOwed}</th>
            </tr>
          </thead>
          <tbody>
            {people.map(person => (
              <tr key={person.id} className="ws-row">
                <th scope="row" className="px-3 py-2 font-medium text-[#22201d]">{person.name || l.posPeopleNoName}</th>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{person.arrears ? formatCurrency(person.arrears) : '—'}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{person.thisMonth ? formatCurrency(person.thisMonth) : '—'}</td>
                <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-[#c4262c]">{formatCurrency(person.owed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

export function PositionCard({ position, loading, l, lang, debts, debtsStatus, onSaveDebt, onCloseDebt, onRetryDebts, onOpenInvestor = null }) {
  // The ladder ends at what is left after the debts; the investor's money is shown
  // as its own clear figure (owner's ask, 14 Dec 2026), not netted into a position.
  const steps = buildPositionSteps(position).filter(step => step.key !== 'position')
  const scale = Math.max(1, ...steps.map(step => Math.abs(step.amount || 0)))
  const subFor = step => {
    if (step.key === 'cash') return l.posCashSub
    if (step.key === 'salaryOwed' && position.salaryOwed > 0) {
      return fillText(l.posSalaryOwedSub, { arrears: formatCurrency(position.salaryArrears), current: formatCurrency(position.salaryThisMonthOwed) })
    }
    if (step.key === 'investor' && position.investor) {
      return fillText(l.posInvestorSub, { invested: formatCurrency(position.investor.invested), earned: formatCurrency(position.investor.earnedBack) })
    }
    return ''
  }

  return (
    <section aria-labelledby="analysis-position-heading" className="ws-panel">
      <div className="flex items-center gap-1">
        <h2 id="analysis-position-heading" className="ws-heading">{l.posTitle}</h2>
        <HelpButton topic="position" title={l.posTitle} />
      </div>
      <p className="ws-caption mt-0.5">{l.posSub}</p>

      <div className="mt-4">
        {loading || !position ? <PositionShimmer label={l.posLoading} /> : (
          <>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))] gap-3">
              <Tile icon={Wallet} chip="green" label={l.posCash} value={signed(position.cash)} tone={position.cash != null && position.cash < 0 ? 'text-[#c4262c]' : ''} />
              <Tile icon={Receipt} chip="amber" label={l.posDebts} value={position.debts == null ? '—' : formatCurrency(position.debts)} sub={l.posDebtsSub} tone={position.debts > 0 ? 'text-[#9a5a00]' : ''} />
              <Tile icon={Scale} chip={position.afterDebts != null && position.afterDebts < 0 ? 'red' : 'green'} label={l.posAfterDebts} value={signed(position.afterDebts)} tone={toneOf(position.afterDebts)} badge={<PlusMinusBadge value={position.afterDebts} l={l} />} />
              <Tile
                icon={HandCoins}
                chip="purple"
                label={l.posInvested}
                value={position.investor ? formatCurrency(position.investor.invested) : '—'}
                sub={position.investor ? fillText(l.posInvestedSub, { remaining: formatCurrency(position.investor.remaining), earned: formatCurrency(position.investor.earnedBack) }) : ''}
                onOpen={position.investor?.invested > 0 ? onOpenInvestor : null}
                openLabel={l.posInvestedOpen}
              />
            </div>

            <div className="mt-5 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="ws-table-head">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-medium">{l.posItem}</th>
                    <th scope="col" aria-hidden="true" className="hidden w-[30%] px-3 py-2 sm:table-cell" />
                    <th scope="col" className="px-3 py-2 text-right font-medium">{l.posAmount}</th>
                  </tr>
                </thead>
                <tbody>
                  {steps.map(step => {
                    const total = step.kind === 'total'
                    const sub = subFor(step)
                    const width = step.amount == null ? 0 : Math.max(step.amount ? 2 : 0, Math.round((Math.abs(step.amount) / scale) * 100))
                    return (
                      <tr key={step.key} className={total ? 'border-y border-[#e4e1de] bg-[#f6f5f3]' : 'ws-row'}>
                        <th scope="row" className="px-3 py-2.5 font-normal">
                          <span className="flex items-center gap-3">
                          <IconChip icon={(STEP_VISUAL[step.key] || [Banknote])[0]} tone={(STEP_VISUAL[step.key] || [null, 'gray'])[1]} small />
                          <span className="min-w-0">
                          {step.key === 'investor' && onOpenInvestor ? (
                            <button type="button" onClick={onOpenInvestor} aria-haspopup="dialog" title={l.posInvestedOpen} className="inline-flex items-center gap-1 text-left font-medium text-[#22201d] hover:underline">
                              {l[STEP_LABEL[step.key]]}<ChevronRight size={14} className="flex-shrink-0 text-[#68655f]" aria-hidden="true" />
                            </button>
                          ) : (
                            <span className={`block text-[#22201d] ${total ? 'font-semibold' : 'font-medium'}`}>{l[STEP_LABEL[step.key]]}</span>
                          )}
                          {sub && <span className="ws-caption block tabular-nums">{sub}</span>}
                          </span>
                          </span>
                        </th>
                        <td aria-hidden="true" className="hidden px-3 py-2.5 sm:table-cell">
                          <div className="h-1.5 overflow-hidden rounded-full bg-[#efece9]">
                            <div className={`h-full rounded-full ${step.amount < 0 ? 'bg-[#c4262c]' : 'bg-[#1d7a52]'}`} style={{ width: `${width}%` }} />
                          </div>
                        </td>
                        <td className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${total ? 'text-base font-semibold' : 'font-semibold'} ${step.kind === 'start' ? (step.amount < 0 ? 'text-[#c4262c]' : 'text-[#22201d]') : toneOf(step.amount === 0 ? null : step.amount)}`}>
                          {signed(step.amount)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            <SalaryPeople people={position.salaryPeople} l={l} />

            {position.salaryAdvances > 0 && (
              <p className="ws-caption mt-3">{fillText(l.posAdvances, { amount: formatCurrency(position.salaryAdvances) })}</p>
            )}

            <DebtsSection debts={debts} status={debtsStatus} today={position.today} l={l} lang={lang} onSave={onSaveDebt} onClose={onCloseDebt} onRetry={onRetryDebts} />
          </>
        )}
      </div>
    </section>
  )
}
