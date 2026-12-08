import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Minus, Phone, Plus, RefreshCw, Send } from 'lucide-react'
import { formatGroupedNumber } from '../lib/formatCurrency'
import { isPublicMenuItem } from '../lib/menuItems'
import { buildFestiveTable, clampFestiveGuests, festiveBotUrl, festiveCopy, festivePublicItems, festiveRequestText } from '../lib/festiveTables'
import { localizedItemText } from '../lib/publicSeo'
import { supabase } from '../lib/supabase'

const PHONE_DISPLAY = '+998 91-509-55-45'
const PHONE_HREF = 'tel:+998915095545'
const TELEGRAM_HREF = 'https://t.me/zarkebab'

function TableShimmer() {
  return (
    <div aria-hidden="true">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map(card => (
          <div key={card} className="lux-line overflow-hidden rounded-2xl border">
            <div className="zk-shimmer aspect-[4/3] w-full !rounded-none" />
            <div className="space-y-2 p-3">
              <div className="zk-shimmer h-4 w-4/5 !rounded-md" />
              <div className="zk-shimmer h-3 w-1/2 !rounded-md" />
            </div>
          </div>
        ))}
      </div>
      <div className="flex items-end justify-between pt-5">
        <div className="zk-shimmer h-4 w-28 !rounded-md" />
        <div className="zk-shimmer h-8 w-36 !rounded-md" />
      </div>
    </div>
  )
}

// The calculator's state for one event: the public menu (loaded once), the party size, the chosen
// example table and the request link. The page keeps it, so its hero can show the same table.
export function useFestiveTable(event, lang) {
  const copy = festiveCopy(event, lang)
  const [items, setItems] = useState([])
  const [menuStatus, setMenuStatus] = useState('loading')
  const [guests, setGuests] = useState(event.guests.default)
  const [tableId, setTableId] = useState(event.tables[0].id)

  // Loads once: the language is presentation only and never refetches the menu.
  const loadMenu = useCallback(async () => {
    setMenuStatus('loading')
    try {
      // The menu and its public price mode together, so the sums match the prices the menu shows.
      const [{ data, error }, prices] = await Promise.all([
        supabase.rpc('get_public_menu_data'),
        supabase.rpc('public_menu_price_settings'),
      ])
      if (error) throw error
      setItems(festivePublicItems((data?.items || []).filter(isPublicMenuItem), prices.error ? null : prices.data))
      setMenuStatus('ready')
    } catch {
      setMenuStatus('error')
    }
  }, [])

  useEffect(() => { loadMenu() }, [loadMenu])

  const table = event.tables.find(entry => entry.id === tableId) || event.tables[0]
  const built = useMemo(() => buildFestiveTable(event, table, guests, items), [event, table, guests, items])
  const tableTitle = copy.tables[table.id][0]
  // The restaurant's bot answers with a picture of this table and passes the request to the staff.
  // Without a configured bot the request opens as a ready-made message instead.
  const requestHref = festiveBotUrl(event, import.meta.env.VITE_TELEGRAM_BOT_USERNAME, { tableId: table.id, guests: built.guests, lang })
    || `${TELEGRAM_HREF}?text=${encodeURIComponent(festiveRequestText(event, lang, { guests: built.guests, tableTitle, rows: built.rows }))}`

  return { menuStatus, loadMenu, guests, setGuests, table, setTableId, built, tableTitle, requestHref }
}

// Party size and table choice on the left, the priced example on the right. Written for any event
// of src/lib/festiveTables.js: a holiday dasturxon or a catering order.
export default function FestiveTableBuilder({ event, lang, state, onNavigate }) {
  const copy = festiveCopy(event, lang)
  const { menuStatus, loadMenu, guests, setGuests, table, setTableId, built, tableTitle, requestHref } = state
  const money = amount => `${formatGroupedNumber(amount)} ${copy.currency}`

  return (
    <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
      <div>
        <p id="festive-guests" className="lux-gold text-xs font-medium uppercase tracking-[0.26em]">{copy.guestsLabel}</p>
        <div className="mt-3 flex items-center gap-4" role="group" aria-labelledby="festive-guests">
          <button type="button" onClick={() => setGuests(value => clampFestiveGuests(event, value - 1))} disabled={guests <= event.guests.min} aria-label={copy.fewer} className="lux-chip flex h-12 w-12 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"><Minus size={18} aria-hidden="true" /></button>
          <p aria-live="polite" className="zk-serif lux-title min-w-[7.5rem] whitespace-nowrap text-center text-[30px] font-semibold leading-none tabular-nums">{copy.guestsUnit(guests)}</p>
          <button type="button" onClick={() => setGuests(value => clampFestiveGuests(event, value + 1))} disabled={guests >= event.guests.max} aria-label={copy.more} className="lux-chip flex h-12 w-12 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"><Plus size={18} aria-hidden="true" /></button>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {event.guests.presets.map(preset => (
            <button key={preset} type="button" aria-pressed={guests === preset} onClick={() => setGuests(preset)} className="lux-chip inline-flex h-11 min-w-11 items-center justify-center rounded-full px-4 text-sm font-medium tabular-nums">{preset}</button>
          ))}
        </div>
        <p className="lux-muted mt-3 text-sm font-light">{copy.largeParty}</p>

        <p id="festive-style" className="lux-gold mt-8 text-xs font-medium uppercase tracking-[0.26em]">{copy.styleLabel}</p>
        <div className="mt-3 flex flex-col gap-2" role="group" aria-labelledby="festive-style">
          {event.tables.map(entry => {
            const [title, text] = copy.tables[entry.id]
            const selected = entry.id === table.id
            return (
              <button key={entry.id} type="button" aria-pressed={selected} onClick={() => setTableId(entry.id)} className={`lux-line min-h-11 rounded-2xl border px-4 py-3 text-left transition-colors ${selected ? 'lux-soft' : ''}`}>
                <span className={`zk-serif block text-[22px] font-semibold leading-tight ${selected ? 'lux-gold' : 'lux-title'}`}>{title}</span>
                <span className="lux-body mt-0.5 block text-sm font-light leading-relaxed">{text}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="lux-glass rounded-[28px] p-5 sm:p-7">
        <h3 className="zk-serif lux-title text-[26px] font-semibold leading-tight">{tableTitle} · {copy.guestsUnit(built.guests)}</h3>
        {menuStatus === 'loading' && <div className="mt-3"><TableShimmer /></div>}
        {menuStatus === 'error' && (
          <div className="mt-4" role="alert">
            <p className="lux-body text-sm leading-relaxed">{copy.loadError}</p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={loadMenu} className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold"><RefreshCw size={16} aria-hidden="true" />{copy.retry}</button>
              <a href={PHONE_HREF} className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold"><Phone size={16} aria-hidden="true" />{PHONE_DISPLAY}</a>
            </div>
          </div>
        )}
        {menuStatus === 'ready' && built.rows.length === 0 && <p className="lux-body mt-4 text-sm leading-relaxed">{copy.emptyTable}</p>}
        {menuStatus === 'ready' && built.rows.length > 0 && (
          <>
            <ul className="mt-4 grid gap-3 min-[340px]:grid-cols-2 sm:grid-cols-3">
              {/* On a two-column phone grid a lone last dish spans the row with a wide photo, so no hole is left. */}
              {built.rows.map(row => {
                const name = localizedItemText(row.item, 'name', lang)
                return (
                  <li key={row.key} className="lux-line group/dish relative overflow-hidden rounded-2xl border min-[340px]:max-sm:[&:last-child:nth-child(odd)]:col-span-2">
                    {row.item.image_url
                      ? <img src={row.item.image_url} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover min-[340px]:max-sm:group-[:last-child:nth-child(odd)]/dish:aspect-[8/3]" />
                      : <span className="lux-soft block aspect-[4/3] w-full" aria-hidden="true" />}
                    <span className="lux-primary absolute right-2 top-2 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums" aria-hidden="true">× {row.quantity}</span>
                    <div className="px-3 pb-3">
                      <Link to={row.path} onClick={click => onNavigate(click, row.path)} className="lux-title inline-flex min-h-11 items-center text-sm font-medium leading-snug hover:underline">{name}</Link>
                      <p className="lux-muted whitespace-nowrap text-xs tabular-nums">{row.quantity} × {money(row.price)}</p>
                      <p className="lux-title mt-0.5 whitespace-nowrap text-sm font-semibold tabular-nums">{money(row.total)}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
            <dl className="mt-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
              <div>
                <dt className="lux-muted text-xs">{copy.perGuest}</dt>
                <dd className="lux-title whitespace-nowrap text-base font-semibold tabular-nums">{money(built.perGuest)}</dd>
              </div>
              <div className="text-right">
                <dt className="lux-muted text-xs">{copy.total}</dt>
                <dd className="zk-serif lux-gold whitespace-nowrap text-[34px] font-semibold leading-none tabular-nums">{money(built.total)}</dd>
              </div>
            </dl>
            <p className="lux-muted mt-4 text-xs leading-relaxed">{copy.priceNote}</p>
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <a href={requestHref} target="_blank" rel="noreferrer" className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold"><Send size={17} aria-hidden="true" />{copy.sendRequest}</a>
              <a href={PHONE_HREF} className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-semibold"><Phone size={17} aria-hidden="true" />{copy.call}</a>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
