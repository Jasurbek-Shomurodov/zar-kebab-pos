import { formatCurrency } from '../../lib/formatCurrency'
import WorkspaceDialog from '../WorkspaceDialog'
import { CreditCard, Monitor, Banknote, DollarSign, UtensilsCrossed, Wallet } from 'lucide-react'
import {
  expenseCategoryLabel,
  expenseDescriptionLabel,
  expensePaymentMethodLabel,
} from '../../lib/expenses'
import { formatLongDate } from '../../lib/dateFormat'
import { RollingValue } from '../RollingNumber'
import { SummaryRow } from './reportPrimitives'

export function ExpenseBreakdownDialog({ rows, expenseSummary, expenseCashflow, otherIncome = 0, cashflowLeft, dateFrom, dateTo, lang, labels, onClose }) {
  const periodLabel = dateFrom === dateTo
    ? formatLongDate(dateTo, lang, dateTo)
    : `${formatLongDate(dateFrom, lang, dateFrom)} — ${formatLongDate(dateTo, lang, dateTo)}`

  return (
    <WorkspaceDialog
      title={labels.expenseDetails}
      description={periodLabel}
      onClose={onClose}
      closeLabel={labels.close}
      variant="sheet"
      size="xl"
      footer={<button type="button" onClick={onClose} className="ws-btn ws-btn-outline">{labels.close}</button>}
    >
      <div className="mb-5 rounded-xl bg-[#f6f5f3] p-4">
        <h3 className="ws-heading mb-3">{labels.leftAfterExpenses}</h3>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <SummaryRow roll icon={Banknote} label={labels.cash} value={formatCurrency(expenseCashflow.byMethod.cash.left)} />
          <SummaryRow roll icon={CreditCard} label={labels.card} value={formatCurrency(expenseCashflow.byMethod.card.left)} />
          <SummaryRow roll icon={Monitor} label={labels.terminal} value={formatCurrency(expenseCashflow.byMethod.terminal.left)} />
          <SummaryRow roll icon={UtensilsCrossed} label={labels.employeeMeals} value={formatCurrency(expenseSummary.employeeMeals || 0)} />
          {otherIncome > 0 && <SummaryRow roll icon={DollarSign} label={labels.otherIncome} value={formatCurrency(otherIncome)} />}
          <SummaryRow roll icon={Wallet} label={labels.totalLeft} value={formatCurrency(cashflowLeft)} bold valueClass={cashflowLeft < 0 ? 'text-[#c4262c]' : 'text-[#1d7a52]'} />
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div>
          <h3 className="ws-heading">{labels.periodExpenses}</h3>
          <p className="ws-caption">{rows.length} {labels.entries}</p>
        </div>
        <p className="whitespace-nowrap text-lg font-semibold tracking-[-.02em] tabular-nums text-[#c4262c]"><RollingValue value={formatCurrency(expenseSummary.total)} /></p>
      </div>

      {rows.length === 0 ? (
        <div className="ws-empty">
          {labels.noExpenses}
        </div>
      ) : (
        <div className="border-t border-[#e4e1de]">
          {rows.map(expense => {
            const title = expense.is_salary_payment
              ? labels.salaryPayment
              : expense.is_salary_bonus
                ? labels.salaryBonus
                : expenseCategoryLabel(expense.category, lang)
            const details = [expense.vendor, expenseDescriptionLabel(expense.description, lang)].filter(Boolean).join(' · ')
            return (
              <div key={expense.id} className="ws-row flex items-start justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#22201d]">{title}</p>
                  <p className="ws-caption mt-1">
                    {formatLongDate(expense.expense_date, lang, expense.expense_date)} · {expensePaymentMethodLabel(expense.payment_method, lang)}
                  </p>
                  {details && <p className="mt-1 text-sm text-[#22201d] [overflow-wrap:anywhere]">{details}</p>}
                </div>
                <p className="flex-shrink-0 whitespace-nowrap text-sm font-semibold tabular-nums text-[#c4262c]">−{formatCurrency(expense.amount)}</p>
              </div>
            )
          })}
        </div>
      )}
    </WorkspaceDialog>
  )
}
