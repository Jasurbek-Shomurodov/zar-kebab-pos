import React, { useCallback, useEffect, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { AlertTriangle, Bot, Loader2 } from 'lucide-react'
import { useAuth } from '../contexts/AuthContext'
import { useApp } from '../store/AppContext'
import { supabase } from '../lib/supabase'
import { canEditFeature } from '../lib/permissions'
import { canConnectAgent, isKnownAgentAddress, redirectHost } from '../lib/agentAccess'
import { Shimmer } from '../components/PageShimmer'

const L = {
  uz: {
    title: 'AI agentni ulash',
    asks: '{name} Zar Kebab POS’ga ulanmoqchi.',
    can: 'Hisobingiz POS’da ocha oladigan sahifalarni ko‘radi. Ruxsat bo‘lsa, bunga xodimlar maoshi, xarajatlar, foyda, retseptlar va mijozlar ismi ham kiradi.',
    cannot: 'Hech narsani o‘zgartira olmaydi.',
    bazaar: 'Sizning nomingizdan yangi bozorlik qo‘sha oladi. Boshqa hech narsani o‘zgartira yoki o‘chira olmaydi.',
    hidden: 'Telefon raqamlari va email manzillari yuborilmaydi.',
    shared: 'Agent o‘qigan ma’lumot uning kompaniyasiga yuboriladi. Faqat hozir o‘zingiz ulayotgan agentga ruxsat bering.',
    account: 'Hisob', returns: 'Qaytish manzili', approve: 'Ruxsat berish', deny: 'Rad etish',
    wrongTitle: 'Bu hisob mos emas',
    wrong: 'Agentni faqat faol xodim hisobi bilan ulash mumkin. Ruxsat so‘rang yoki boshqa hisob bilan kiring.',
    signOut: 'Boshqa hisob bilan kirish', retry: 'Qayta urinish',
    unknown: 'Bu manzil Claude, ChatGPT yoki o‘z kompyuteringizga tegishli emas, shuning uchun ruxsat berib bo‘lmaydi.',
    missing: 'Havola to‘liq emas. Ulanishni agentdan qaytadan boshlang.',
    failed: 'So‘rovni ochib bo‘lmadi yoki muddati tugagan. Qayta urinib ko‘ring yoki ulanishni agentdan qaytadan boshlang.',
  },
  ru: {
    title: 'Подключение ИИ-агента',
    asks: '{name} хочет подключиться к POS Zar Kebab.',
    can: 'Увидит те страницы, которые ваш аккаунт открывает в POS. При наличии доступа это и зарплаты сотрудников, расходы, прибыль, рецепты и имена клиентов.',
    cannot: 'Ничего не сможет изменить.',
    bazaar: 'Сможет добавлять новые закупки на базаре от вашего имени. Изменить или удалить ничего не сможет.',
    hidden: 'Номера телефонов и адреса почты не передаются.',
    shared: 'Всё, что прочитает агент, получит его компания. Разрешайте только агенту, которого подключаете сейчас сами.',
    account: 'Аккаунт', returns: 'Адрес возврата', approve: 'Разрешить', deny: 'Отклонить',
    wrongTitle: 'Этот аккаунт не подходит',
    wrong: 'Подключить агента можно только с активным аккаунтом сотрудника. Попросите доступ или войдите в другой аккаунт.',
    signOut: 'Войти в другой аккаунт', retry: 'Повторить',
    unknown: 'Этот адрес не принадлежит Claude, ChatGPT или вашему компьютеру, поэтому разрешить доступ нельзя.',
    missing: 'Ссылка неполная. Начните подключение в агенте заново.',
    failed: 'Не удалось открыть запрос, или он истёк. Повторите или начните подключение в агенте заново.',
  },
  en: {
    title: 'Connect an AI agent',
    asks: '{name} wants to connect to the Zar Kebab POS.',
    can: 'It can see the pages your account can open in the POS. With access, that includes staff salaries, expenses, profit, recipes and customer names.',
    cannot: 'It cannot change anything.',
    bazaar: 'It can add new bazaar purchases in your name. It cannot change or delete anything else.',
    hidden: 'Phone numbers and email addresses are not sent.',
    shared: 'Whatever the agent reads goes to its company. Approve only an agent you are connecting yourself right now.',
    account: 'Account', returns: 'Returns to', approve: 'Allow', deny: 'Deny',
    wrongTitle: 'This account cannot be used',
    wrong: 'Only an active staff account can connect an agent. Ask for access or use another account.',
    signOut: 'Use another account', retry: 'Try again',
    unknown: 'This address does not belong to Claude, ChatGPT or your own computer, so access cannot be allowed.',
    missing: 'The link is incomplete. Start the connection again from the agent.',
    failed: 'The request could not be opened or has expired. Try again, or start the connection again from the agent.',
  },
}

function Row({ label, value }) {
  return (
    <div className="flex items-start justify-between gap-4 py-2.5">
      <dt className="ws-caption flex-shrink-0">{label}</dt>
      <dd className="text-right text-sm font-medium [overflow-wrap:anywhere]">{value}</dd>
    </div>
  )
}

/** Supabase's OAuth server sends the browser here when an agent asks to connect to /api/mcp. */
export default function AgentAccess() {
  const { profile, signOut } = useAuth()
  const { state } = useApp()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const l = L[state.lang] || L.ru
  const authorizationId = searchParams.get('authorization_id') || ''
  const allowed = canConnectAgent(profile)
  const [request, setRequest] = useState(null)
  const known = isKnownAgentAddress(request?.redirect_uri)
  // A code from L, worded at render.
  const [errorCode, setErrorCode] = useState('')
  const [busy, setBusy] = useState('')

  const returnToAgent = useCallback(url => {
    if (isKnownAgentAddress(url)) window.location.assign(url)
    else setErrorCode('unknown')
  }, [])

  const load = useCallback(async () => {
    setErrorCode('')
    setRequest(null)
    try {
      const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(authorizationId)
      if (error) throw error
      // Already approved earlier: Supabase answers with the way back to the agent. It
      // remembers the agent, not its address, so the address is checked again here.
      if (data?.redirect_url) returnToAgent(data.redirect_url)
      else setRequest(data)
    } catch {
      setErrorCode('failed')
    }
  }, [authorizationId, returnToAgent])

  useEffect(() => {
    if (!allowed) return
    if (authorizationId) load()
    else setErrorCode('missing')
  }, [allowed, authorizationId, load])

  async function decide(action) {
    setBusy(action)
    setErrorCode('')
    try {
      const oauth = supabase.auth.oauth
      const { data, error } = action === 'approve'
        ? await oauth.approveAuthorization(authorizationId, { skipBrowserRedirect: true })
        : await oauth.denyAuthorization(authorizationId, { skipBrowserRedirect: true })
      if (error) throw error
      // A refusal carries no code, so it may go back anywhere.
      if (action === 'approve') returnToAgent(data.redirect_url)
      else window.location.assign(data.redirect_url)
    } catch {
      setErrorCode('failed')
      setBusy('')
    }
  }

  async function switchAccount() {
    const returnTo = `/oauth/consent?authorization_id=${encodeURIComponent(authorizationId)}`
    try {
      await signOut()
    } finally {
      navigate(`/login?returnTo=${encodeURIComponent(returnTo)}`, { replace: true })
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f6f5f3] p-4">
      <section className="ws-panel w-full max-w-md">
        <h1 className="flex items-center gap-2.5 text-lg font-semibold">
          <Bot size={22} className="text-[#ff5a00]" aria-hidden="true" />
          {allowed ? l.title : l.wrongTitle}
        </h1>

        {!allowed && (
          <>
            <p className="mt-3 text-sm">{l.wrong}</p>
            <dl className="mt-3"><Row label={l.account} value={profile?.email || ''} /></dl>
            <button type="button" onClick={switchAccount} className="ws-btn ws-btn-primary mt-4 w-full">{l.signOut}</button>
          </>
        )}

        {allowed && errorCode && (
          <div role="alert" className="mt-4 flex items-start gap-2 text-sm text-[#c4262c]">
            <AlertTriangle size={16} className="mt-0.5 flex-shrink-0" aria-hidden="true" />
            <span>{l[errorCode]}</span>
          </div>
        )}
        {allowed && errorCode === 'failed' && !request && (
          <button type="button" onClick={load} className="ws-btn ws-btn-outline mt-4 w-full">{l.retry}</button>
        )}

        {allowed && !request && !errorCode && (
          <div aria-busy="true" className="mt-4 space-y-3">
            <Shimmer className="h-4 w-3/4" />
            <Shimmer className="h-4 w-full" />
            <Shimmer className="h-4 w-5/6" />
            <Shimmer className="h-11 w-full rounded-[10px]" />
          </div>
        )}

        {allowed && request && (
          <>
            <p className="mt-3 text-sm font-medium [overflow-wrap:anywhere]">{l.asks.replace('{name}', () => request.client?.name || 'AI')}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
              <li>{l.can}</li>
              <li>{canEditFeature(profile, 'bazaar') ? l.bazaar : l.cannot}</li>
              <li>{l.hidden}</li>
              <li>{l.shared}</li>
            </ul>
            <dl className="mt-3 divide-y divide-[#e4e1de]">
              <Row label={l.account} value={profile?.email || ''} />
              <Row label={l.returns} value={redirectHost(request.redirect_uri)} />
            </dl>
            {!known && <p role="alert" className="mt-3 text-sm text-[#c4262c]">{l.unknown}</p>}
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" disabled={Boolean(busy)} onClick={() => decide('deny')} className="ws-btn ws-btn-outline">
                {busy === 'deny' && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}{l.deny}
              </button>
              <button type="button" disabled={Boolean(busy) || !known} onClick={() => decide('approve')} className="ws-btn ws-btn-primary">
                {busy === 'approve' && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}{l.approve}
              </button>
            </div>
          </>
        )}
      </section>
    </main>
  )
}
