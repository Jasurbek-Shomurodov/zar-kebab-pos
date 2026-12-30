import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Bot, Loader2 } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { withReadTimeout, withWriteTimeout } from '../lib/writeTimeout'
import { formatDateTime } from '../lib/dateFormat'
import WorkspaceDialog from './WorkspaceDialog'
import { Shimmer } from './PageShimmer'

const L = {
  uz: {
    title: 'Ulangan AI agentlar',
    hint: 'Agent o‘zi ulangan hisob ko‘radigan ma’lumotni o‘qiydi. Tanimagan agentni uzib qo‘ying.',
    empty: 'Hech qanday agent ulanmagan.',
    connected: 'Ulangan', used: 'Oxirgi marta yangilangan', disconnect: 'Uzish', cancel: 'Bekor qilish', close: 'Yopish',
    confirm: '{agent} uzilsinmi?',
    confirmText: '{account} hisobidagi ulanish darhol to‘xtaydi. Qayta ulash uchun yana ruxsat berish kerak bo‘ladi.',
    loadFailed: 'Ro‘yxatni yuklab bo‘lmadi.', failed: 'Uzib bo‘lmadi. Qayta urinib ko‘ring.', retry: 'Qayta urinish',
  },
  ru: {
    title: 'Подключённые ИИ-агенты',
    hint: 'Агент читает то, что доступно аккаунту, через который он подключён. Незнакомого агента отключите.',
    empty: 'Нет подключённых агентов.',
    connected: 'Подключён', used: 'Последнее обновление', disconnect: 'Отключить', cancel: 'Отмена', close: 'Закрыть',
    confirm: 'Отключить {agent}?',
    confirmText: 'Доступ через аккаунт {account} прекратится сразу. Чтобы подключить снова, нужно будет ещё раз дать разрешение.',
    loadFailed: 'Не удалось загрузить список.', failed: 'Не удалось отключить. Попробуйте ещё раз.', retry: 'Повторить',
  },
  en: {
    title: 'Connected AI agents',
    hint: 'An agent reads what the account it is connected with can see. Disconnect any agent you do not recognize.',
    empty: 'No agents are connected.',
    connected: 'Connected', used: 'Last refreshed', disconnect: 'Disconnect', cancel: 'Cancel', close: 'Close',
    confirm: 'Disconnect {agent}?',
    confirmText: 'Access through the account {account} stops at once. Connecting again will need a new approval.',
    loadFailed: 'The list could not be loaded.', failed: 'Could not disconnect. Try again.', retry: 'Try again',
  },
}

/** Owners only (326): every AI agent connected to /api/mcp, with a way to cut it off. */
export default function AgentConnections({ lang }) {
  const l = L[lang] || L.ru
  const [rows, setRows] = useState(null)
  const [loadFailed, setLoadFailed] = useState(false)
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const cancelRef = useRef(null)

  const load = useCallback(async () => {
    setLoadFailed(false)
    try {
      const { data, error } = await withReadTimeout(signal => supabase.rpc('list_agent_connections').abortSignal(signal), 'LIST_AGENT_CONNECTIONS')
      if (error) throw error
      setRows(data || [])
    } catch {
      setLoadFailed(true)
    }
  }, [])

  useEffect(() => { load() }, [load])

  async function disconnect() {
    setBusy(true)
    setFailed(false)
    try {
      const { error } = await withWriteTimeout(
        signal => supabase.rpc('disconnect_agent', { p_user_id: target.user_id, p_client_id: target.client_id }).abortSignal(signal),
        'DISCONNECT_AGENT',
      )
      if (error) throw error
      setTarget(null)
      await load()
    } catch {
      // Disconnecting twice is harmless, so a timeout is simply tried again.
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="ws-panel ws-panel-flush">
      <div className="border-b border-[#e4e1de] px-5 py-4">
        <h2 className="ws-heading">{l.title}</h2>
        <p className="ws-caption mt-0.5">{l.hint}</p>
      </div>
      {loadFailed && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 px-4 py-4 text-sm text-[#c4262c] sm:px-5">
          <span>{l.loadFailed}</span>
          <button type="button" onClick={load} className="ws-btn ws-btn-outline ws-btn-sm">{l.retry}</button>
        </div>
      )}
      {!rows && !loadFailed && (
        <div aria-busy="true" className="space-y-3 px-4 py-4 sm:px-5">
          <Shimmer className="h-4 w-1/2" />
          <Shimmer className="h-3 w-3/4" />
        </div>
      )}
      {!loadFailed && rows?.length === 0 && <p className="ws-caption px-4 py-4 sm:px-5">{l.empty}</p>}
      {!loadFailed && rows?.map(row => (
        <div key={`${row.user_id}-${row.client_id}`} className="ws-row flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-4 sm:px-5">
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#efece9] text-[#68655f]">
              <Bot size={16} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#22201d] [overflow-wrap:anywhere]">{row.agent_name} · {row.account_name}</p>
              <p className="ws-caption mt-0.5">{l.connected}: {formatDateTime(row.connected_at)} · {l.used}: {formatDateTime(row.last_used_at)}</p>
            </div>
          </div>
          <button type="button" onClick={() => { setFailed(false); setTarget(row) }} className="ws-btn ws-btn-outline ws-btn-sm">{l.disconnect}</button>
        </div>
      ))}
      {target && (
        <WorkspaceDialog
          variant="alert"
          size="sm"
          title={l.confirm.replace('{agent}', () => target.agent_name)}
          onClose={() => setTarget(null)}
          closeLabel={l.close}
          busy={busy}
          initialFocusRef={cancelRef}
          notice={failed ? <p role="alert" className="ws-notice ws-tone-negative">{l.failed}</p> : null}
          footer={(
            <>
              <button ref={cancelRef} type="button" disabled={busy} onClick={() => setTarget(null)} className="ws-btn ws-btn-outline">{l.cancel}</button>
              <button type="button" disabled={busy} onClick={disconnect} className="ws-btn ws-btn-primary">
                {busy && <Loader2 size={15} className="animate-spin" aria-hidden="true" />}{l.disconnect}
              </button>
            </>
          )}
        >
          <p className="text-sm">{l.confirmText.replace('{account}', () => target.account_name)}</p>
        </WorkspaceDialog>
      )}
    </section>
  )
}
