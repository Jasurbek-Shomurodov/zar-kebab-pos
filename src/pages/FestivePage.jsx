import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, Clock3, CreditCard, Flame, Globe2, Instagram, MapPin, Minus, Phone, Plus, RefreshCw, Send, ShieldCheck,
} from 'lucide-react'
import LanguageSwitcher from '../components/LanguageSwitcher'
import ThemeToggle from '../components/ThemeToggle'
import { getBrandLogo } from '../lib/brandLogo'
import { formatGroupedNumber } from '../lib/formatCurrency'
import { isPublicMenuItem } from '../lib/menuItems'
import {
  buildFestiveTable, clampFestiveGuests, festiveBotUrl, festiveCopy, festiveRequestText, festiveSeo,
} from '../lib/festiveTables'
import { PUBLIC_SITE_ORIGIN, localizedItemText } from '../lib/publicSeo'
import { supabase } from '../lib/supabase'
import { useApp } from '../store/AppContext'

const PHONE_DISPLAY = '+998 91-509-55-45'
const PHONE_HREF = 'tel:+998915095545'
const TELEGRAM_HREF = 'https://t.me/zarkebab'
const INSTAGRAM_HREF = 'https://www.instagram.com/zarkebab'
const YANDEX_MAP_HREF = 'https://yandex.com/maps/org/zarkebab/34684464035/'
const GOOGLE_MAP_HREF = 'https://www.google.com/maps/search/?api=1&query=Zar+Kebab+Matbuotchilar+17+Tashkent'

const WHY_ICONS = [ShieldCheck, Flame, Globe2, CreditCard]
// Bulb positions along the garland wire (x, y of the wire at that point).
const GARLAND_BULBS = [[40, 13], [120, 21], [200, 25], [280, 25], [360, 21], [440, 13], [520, 21], [600, 25], [680, 25], [760, 21]]

function upsertMeta(name, content) {
  let tag = document.querySelector(`meta[name="${name}"]`)
  if (!tag) {
    tag = document.createElement('meta')
    tag.setAttribute('name', name)
    document.head.appendChild(tag)
  }
  tag.setAttribute('content', content)
}

// A still string of lights: festive without a looping animation.
function Garland() {
  return (
    <svg viewBox="0 0 800 44" preserveAspectRatio="xMidYMin slice" aria-hidden="true" className="lux-gold pointer-events-none absolute inset-x-0 top-0 h-9 w-full sm:h-11">
      <path d="M0 2 Q200 44 400 2 T800 2" fill="none" className="stroke-current opacity-40" strokeWidth="1.5" />
      {GARLAND_BULBS.map(([x, y], index) => (
        <circle key={x} cx={x} cy={y + 6} r={index % 2 ? 4 : 5} className={`fill-current ${index % 3 === 0 ? 'opacity-90' : index % 3 === 1 ? 'opacity-60' : 'opacity-35'}`} />
      ))}
    </svg>
  )
}

// The ornament across the top of the hero, by the event's `decor`. A holiday without one stays plain.
const DECOR = { garland: Garland }

function SectionHeading({ children, text = '' }) {
  return (
    <div className="max-w-3xl">
      <h2 className="zk-serif lux-title text-[34px] font-semibold leading-tight sm:text-[44px]">{children}</h2>
      {text && <p className="lux-muted mt-2 text-sm font-light leading-relaxed sm:text-base">{text}</p>}
    </div>
  )
}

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

// One page for every holiday: the event (src/lib/festiveEvents.js) brings the copy, the example
// dasturxons, the ornament and the countdown; this component only lays them out.
export default function FestivePage({ event }) {
  const navigate = useNavigate()
  const { state } = useApp()
  const lang = state.lang || 'ru'
  const copy = festiveCopy(event, lang)
  const Decor = DECOR[event.decor]

  const [items, setItems] = useState([])
  const [menuStatus, setMenuStatus] = useState('loading')
  const [guests, setGuests] = useState(event.guests.default)
  const [tableId, setTableId] = useState(event.tables[0].id)

  const year = event.yearFor()
  const daysLeft = event.daysUntil()

  // Loads once: the language is presentation only and never refetches the menu.
  const loadMenu = useCallback(async () => {
    setMenuStatus('loading')
    try {
      const { data, error } = await supabase.rpc('get_public_menu_data')
      if (error) throw error
      setItems((data?.items || []).filter(isPublicMenuItem))
      setMenuStatus('ready')
    } catch {
      setMenuStatus('error')
    }
  }, [])

  useEffect(() => { loadMenu() }, [loadMenu])

  useEffect(() => {
    const seo = festiveSeo(event, lang)
    const previousTitle = document.title
    const canonical = document.querySelector('link[rel="canonical"]')
    const previousCanonical = canonical?.getAttribute('href')
    document.title = seo.title
    upsertMeta('description', seo.description)
    upsertMeta('keywords', seo.keywords)
    canonical?.setAttribute('href', event.url)
    document.documentElement.lang = lang
    return () => {
      document.title = previousTitle
      canonical?.setAttribute('href', previousCanonical || `${PUBLIC_SITE_ORIGIN}/`)
    }
  }, [event, lang])

  const table = event.tables.find(entry => entry.id === tableId) || event.tables[0]
  const built = useMemo(() => buildFestiveTable(event, table, guests, items), [event, table, guests, items])
  const plates = built.rows.filter(row => row.item.image_url).slice(0, 6)
  const tableTitle = copy.tables[table.id][0]
  // The restaurant's bot answers with a picture of this table and passes the request to the staff.
  // Without a configured bot the request opens as a ready-made message instead.
  const requestHref = festiveBotUrl(event, import.meta.env.VITE_TELEGRAM_BOT_USERNAME, { tableId: table.id, guests: built.guests, lang })
    || `${TELEGRAM_HREF}?text=${encodeURIComponent(festiveRequestText(event, lang, { guests: built.guests, tableTitle, rows: built.rows }))}`
  const money = amount => `${formatGroupedNumber(amount)} ${copy.currency}`

  function animatedNavigate(click, path) {
    click.preventDefault()
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduceMotion || typeof document.startViewTransition !== 'function') {
      navigate(path)
      return
    }
    document.startViewTransition(() => {
      flushSync(() => navigate(path))
    })
  }

  return (
    <div className="zk-lux public-page-enter min-h-screen">
      <header className="lux-header sticky top-0 z-40 border-b">
        <div className="mx-auto grid h-16 max-w-[1280px] grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 sm:h-20 sm:px-6">
          <Link to="/menu" onClick={click => animatedNavigate(click, '/menu')} aria-label={copy.back} className="lux-muted -ml-2 inline-flex min-h-11 min-w-11 items-center justify-center gap-2 justify-self-start rounded-full px-2 text-sm font-medium hover:underline sm:justify-start">
            <ArrowLeft size={18} aria-hidden="true" className="flex-shrink-0" />
            <span className="hidden sm:inline">{copy.back}</span>
          </Link>
          <Link to="/menu" onClick={click => animatedNavigate(click, '/menu')} aria-label="Zar Kebab" className="flex min-h-11 items-center gap-2.5 justify-self-center sm:gap-3">
            <img src={getBrandLogo(lang)} alt="" className="h-11 w-auto object-contain sm:h-14" />
            <span className="lux-gold hidden whitespace-nowrap text-xs font-black uppercase tracking-[0.15em] min-[360px]:inline">Zar Kebab</span>
          </Link>
          <div className="flex items-center gap-2 justify-self-end">
            <ThemeToggle lang={lang} variant="lux" className="!h-11 !w-11" />
            <LanguageSwitcher variant="lux" />
          </div>
        </div>
      </header>

      <main>
        <section className="lux-page-2 lux-line relative overflow-hidden border-b">
          {Decor && <Decor />}
          <div className="mx-auto flex max-w-[960px] flex-col items-center px-4 pb-12 pt-16 text-center sm:px-6 sm:pb-16 sm:pt-24">
            <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.eyebrow(year)}</p>
            <h1 className="zk-serif lux-title mt-3 text-[40px] font-semibold leading-[1.02] sm:text-[64px]">{copy.title}</h1>
            <p className="lux-body mt-4 max-w-2xl text-base font-light leading-relaxed sm:text-lg">{copy.intro}</p>
            <div className="lux-glass mt-7 rounded-2xl px-6 py-3">
              <p className="lux-gold text-xs font-medium uppercase tracking-[0.2em]">{daysLeft > 0 ? copy.countdownLabel : `${year}`}</p>
              <p className="zk-serif lux-title text-[30px] font-semibold leading-tight tabular-nums">{daysLeft > 0 ? copy.countdownDays(daysLeft) : copy.countdownArrived}</p>
            </div>
            <div className="mt-7 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
              <a href="#table" className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold">{copy.buildCta}<ArrowRight size={17} aria-hidden="true" /></a>
              <a href={PHONE_HREF} className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold"><Phone size={17} aria-hidden="true" />{copy.call}</a>
            </div>
            <ul className="mt-6 flex flex-wrap justify-center gap-2 text-xs font-medium">
              {copy.tags.map(tag => (
                <li key={tag} className="lux-chip lux-chip-static inline-flex items-center rounded-full px-3 py-2">{tag}</li>
              ))}
            </ul>
            {/* The chosen dasturxon as plates on a table; the menu loads once and the plates follow the choice. */}
            {menuStatus !== 'error' && (
              <div aria-hidden="true" className="mt-9 flex min-h-20 justify-center pl-4 sm:min-h-28 sm:pl-6">
                {menuStatus === 'loading'
                  ? [0, 1, 2, 3, 4].map(plate => <span key={plate} className="zk-shimmer -ml-4 h-20 w-20 flex-shrink-0 !rounded-full sm:-ml-6 sm:h-28 sm:w-28" />)
                  : plates.map(row => <img key={row.key} src={row.item.image_url} alt="" className="lux-line -ml-4 h-20 w-20 flex-shrink-0 rounded-full border-2 object-cover sm:-ml-6 sm:h-28 sm:w-28" />)}
              </div>
            )}
          </div>
        </section>

        <section id="table" className="scroll-mt-24">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
            <SectionHeading text={copy.builderText}>{copy.builderTitle}</SectionHeading>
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
                    <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                      {built.rows.map(row => {
                        const name = localizedItemText(row.item, 'name', lang)
                        return (
                          <li key={row.key} className="lux-line relative overflow-hidden rounded-2xl border">
                            {row.item.image_url
                              ? <img src={row.item.image_url} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                              : <span className="lux-soft block aspect-[4/3] w-full" aria-hidden="true" />}
                            <span className="lux-primary absolute right-2 top-2 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums" aria-hidden="true">× {row.quantity}</span>
                            <div className="px-3 pb-3">
                              <Link to={row.path} onClick={click => animatedNavigate(click, row.path)} className="lux-title inline-flex min-h-11 items-center text-sm font-medium leading-snug hover:underline">{name}</Link>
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
          </div>
        </section>

        <section className="lux-page-2 lux-line border-y">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
          <SectionHeading>{copy.formatsTitle}</SectionHeading>
          <ol className="mt-5 grid gap-x-10 lg:grid-cols-3">
            {copy.formats.map(([title, text], index) => (
              <li key={title} className="lux-line flex gap-4 border-b py-5">
                <span className="zk-serif lux-gold w-8 flex-shrink-0 text-[28px] font-semibold leading-none tabular-nums">{index + 1}</span>
                <div>
                  <h3 className="zk-serif lux-title text-[24px] font-semibold leading-tight">{title}</h3>
                  <p className="lux-body mt-1.5 text-sm font-light leading-relaxed">{text}</p>
                </div>
              </li>
            ))}
          </ol>
          </div>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
          <SectionHeading>{copy.whyTitle}</SectionHeading>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {copy.why.map(([title, text], index) => {
              const Icon = WHY_ICONS[index]
              return (
                <article key={title} className="lux-glass rounded-[28px] p-6">
                  <span className="lux-soft lux-gold flex h-12 w-12 items-center justify-center rounded-full"><Icon size={21} aria-hidden="true" /></span>
                  <h3 className="zk-serif lux-title mt-5 text-[24px] font-semibold leading-tight">{title}</h3>
                  <p className="lux-body mt-2 text-sm font-light leading-relaxed">{text}</p>
                </article>
              )
            })}
          </div>
        </section>

        <section className="lux-page-2 lux-line border-y">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
            <SectionHeading>{copy.stepsTitle}</SectionHeading>
            <ol className="mt-7 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {copy.steps.map((step, index) => (
                <li key={step} className="lux-line border-t pt-4">
                  <span className="zk-serif lux-gold text-[34px] font-semibold leading-none tabular-nums">{index + 1}</span>
                  <p className="lux-title mt-2 text-base font-medium leading-snug">{step}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="faq" className="mx-auto max-w-[1280px] scroll-mt-24 px-4 py-12 sm:px-6 sm:py-16">
          <SectionHeading>{copy.faqTitle}</SectionHeading>
          <div className="mt-5 max-w-3xl">
            {copy.faq.map(([question, answer]) => (
              <details key={question} className="lux-line group border-b">
                <summary className="lux-title flex min-h-11 cursor-pointer list-none items-center justify-between gap-4 py-4 text-base font-medium leading-snug [&::-webkit-details-marker]:hidden">
                  {question}
                  <Plus size={18} aria-hidden="true" className="lux-gold flex-shrink-0 transition-transform duration-150 group-open:rotate-45" />
                </summary>
                <p className="lux-body pb-5 text-sm font-light leading-relaxed sm:text-base">{answer}</p>
              </details>
            ))}
          </div>
        </section>

        <section id="contacts" className="scroll-mt-24 px-4 pb-12 sm:px-6 sm:pb-16">
          <div className="lux-glass mx-auto grid max-w-[1280px] gap-8 rounded-[32px] px-6 py-8 sm:px-10 sm:py-10 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="max-w-2xl">
              <h2 className="zk-serif lux-title text-[32px] font-semibold leading-tight sm:text-[40px]">{copy.contactTitle}</h2>
              <p className="lux-muted mt-2 text-sm font-light leading-relaxed sm:text-base">{copy.contactText}</p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <a href={TELEGRAM_HREF} target="_blank" rel="noreferrer" className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold"><Send size={17} aria-hidden="true" />{copy.telegram}</a>
                <a href={PHONE_HREF} className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold"><Phone size={17} aria-hidden="true" />{copy.call}</a>
              </div>
            </div>
            <div className="lux-body flex flex-col text-sm">
              <a href={PHONE_HREF} className="zk-serif lux-title inline-flex min-h-11 items-center text-[26px] font-semibold hover:underline">{PHONE_DISPLAY}</a>
              <p className="flex min-h-11 items-center gap-2"><Clock3 size={16} aria-hidden="true" className="lux-gold flex-shrink-0" />{copy.hours}</p>
              <p className="flex min-h-11 items-center gap-2"><MapPin size={16} aria-hidden="true" className="lux-gold flex-shrink-0" />{copy.address}</p>
              <p className="flex flex-wrap gap-x-5">
                <a href={YANDEX_MAP_HREF} target="_blank" rel="noreferrer" className="lux-gold inline-flex min-h-11 items-center font-semibold hover:underline">{copy.yandexMaps}</a>
                <a href={GOOGLE_MAP_HREF} target="_blank" rel="noreferrer" className="lux-gold inline-flex min-h-11 items-center font-semibold hover:underline">{copy.googleMaps}</a>
              </p>
              <a href={INSTAGRAM_HREF} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 hover:underline"><Instagram size={16} aria-hidden="true" className="lux-gold" />@zarkebab</a>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
