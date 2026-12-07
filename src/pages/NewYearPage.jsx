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
  NEW_YEAR_COPY, NEW_YEAR_DEFAULT_GUESTS, NEW_YEAR_GUEST_PRESETS, NEW_YEAR_MAX_GUESTS, NEW_YEAR_MIN_GUESTS,
  NEW_YEAR_TABLES, NEW_YEAR_URL, buildNewYearTable, clampNewYearGuests, daysUntilNewYear, newYearBotUrl, newYearFor,
  newYearRequestText, newYearSeo,
} from '../lib/newYearContent'
import { PUBLIC_SITE_ORIGIN, localizedItemText } from '../lib/publicSeo'
import { supabase } from '../lib/supabase'
import { useApp } from '../store/AppContext'
import heroImage from '../assets/brand/zarkebab-hero-kebab.webp'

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
      {[0, 1, 2, 3, 4].map(row => (
        <div key={row} className="lux-line flex items-center gap-3 border-b py-3">
          <div className="zk-shimmer h-14 w-14 flex-shrink-0 !rounded-xl" />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="zk-shimmer h-4 w-3/5 !rounded-md" />
            <div className="zk-shimmer h-3 w-1/4 !rounded-md" />
          </div>
          <div className="zk-shimmer h-4 w-20 !rounded-md" />
        </div>
      ))}
      <div className="flex items-end justify-between pt-5">
        <div className="zk-shimmer h-4 w-28 !rounded-md" />
        <div className="zk-shimmer h-8 w-36 !rounded-md" />
      </div>
    </div>
  )
}

export default function NewYearPage() {
  const navigate = useNavigate()
  const { state } = useApp()
  const lang = state.lang || 'ru'
  const copy = NEW_YEAR_COPY[lang] || NEW_YEAR_COPY.en

  const [items, setItems] = useState([])
  const [menuStatus, setMenuStatus] = useState('loading')
  const [guests, setGuests] = useState(NEW_YEAR_DEFAULT_GUESTS)
  const [tableId, setTableId] = useState(NEW_YEAR_TABLES[0].id)

  const year = newYearFor()
  const daysLeft = daysUntilNewYear()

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
    const seo = newYearSeo(lang)
    const previousTitle = document.title
    const canonical = document.querySelector('link[rel="canonical"]')
    const previousCanonical = canonical?.getAttribute('href')
    document.title = seo.title
    upsertMeta('description', seo.description)
    upsertMeta('keywords', seo.keywords)
    canonical?.setAttribute('href', NEW_YEAR_URL)
    document.documentElement.lang = lang
    return () => {
      document.title = previousTitle
      canonical?.setAttribute('href', previousCanonical || `${PUBLIC_SITE_ORIGIN}/`)
    }
  }, [lang])

  const table = NEW_YEAR_TABLES.find(entry => entry.id === tableId) || NEW_YEAR_TABLES[0]
  const built = useMemo(() => buildNewYearTable(table, guests, items), [table, guests, items])
  const tableTitle = copy.tables[table.id][0]
  // The restaurant's bot answers with a picture of this table and passes the request to the staff.
  // Without a configured bot the request opens as a ready-made message instead.
  const requestHref = newYearBotUrl(import.meta.env.VITE_TELEGRAM_BOT_USERNAME, { tableId: table.id, guests: built.guests, lang })
    || `${TELEGRAM_HREF}?text=${encodeURIComponent(newYearRequestText(lang, { guests: built.guests, tableTitle, rows: built.rows }))}`
  const money = amount => `${formatGroupedNumber(amount)} ${copy.currency}`

  function animatedNavigate(event, path) {
    event.preventDefault()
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
          <Link to="/menu" onClick={event => animatedNavigate(event, '/menu')} aria-label={copy.back} className="lux-muted -ml-2 inline-flex min-h-11 min-w-11 items-center justify-center gap-2 justify-self-start rounded-full px-2 text-sm font-medium hover:underline sm:justify-start">
            <ArrowLeft size={18} aria-hidden="true" className="flex-shrink-0" />
            <span className="hidden sm:inline">{copy.back}</span>
          </Link>
          <Link to="/menu" onClick={event => animatedNavigate(event, '/menu')} aria-label="Zar Kebab" className="flex min-h-11 items-center gap-2.5 justify-self-center sm:gap-3">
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
          <Garland />
          <div className="mx-auto grid max-w-[1280px] gap-8 px-4 pb-12 pt-14 sm:px-6 sm:pb-16 sm:pt-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-12">
            <div>
              <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.eyebrow(year)}</p>
              <h1 className="zk-serif lux-title mt-3 text-[40px] font-semibold leading-[1.02] sm:text-[60px]">{copy.title}</h1>
              <p className="lux-body mt-4 max-w-2xl text-base font-light leading-relaxed sm:text-lg">{copy.intro}</p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <a href={TELEGRAM_HREF} target="_blank" rel="noreferrer" className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold"><Send size={17} aria-hidden="true" />{copy.book}</a>
                <a href="#table" className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold">{copy.buildCta}<ArrowRight size={17} aria-hidden="true" /></a>
              </div>
              <ul className="mt-6 flex flex-wrap gap-2 text-xs font-medium">
                {copy.tags.map(tag => (
                  <li key={tag} className="lux-chip lux-chip-static inline-flex items-center rounded-full px-3 py-2">{tag}</li>
                ))}
              </ul>
            </div>
            <div className="relative">
              <div className="lux-glass rounded-[28px] p-2">
                <img src={heroImage} alt="" fetchpriority="high" className="aspect-[4/3] w-full rounded-[22px] object-cover" />
              </div>
              <div className="lux-glass absolute -bottom-4 left-5 rounded-2xl px-4 py-3">
                <p className="lux-gold text-xs font-medium uppercase tracking-[0.2em]">{daysLeft > 0 ? copy.countdownLabel : `${year}`}</p>
                <p className="zk-serif lux-title text-[22px] font-semibold leading-tight tabular-nums">{daysLeft > 0 ? copy.countdownDays(daysLeft) : copy.countdownArrived}</p>
              </div>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
          <SectionHeading>{copy.formatsTitle}</SectionHeading>
          <ol className="mt-5 grid gap-x-10 lg:grid-cols-3">
            {copy.formats.map(([title, text], index) => (
              <li key={title} className="lux-line flex gap-4 border-b py-5">
                <span className="zk-serif lux-gold w-8 flex-shrink-0 text-[28px] font-semibold leading-none tabular-nums">{index + 1}</span>
                <div>
                  <h3 className="zk-serif lux-title text-[24px] font-semibold leading-tight">{title}</h3>
                  <p className="lux-body mt-1.5 text-sm font-light leading-relaxed">{text}</p>
                  {index === 2 && (
                    <p className="mt-1 flex flex-wrap gap-x-5">
                      <Link to="/corporate-sets" onClick={event => animatedNavigate(event, '/corporate-sets')} className="lux-gold inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline">{copy.formatLinks[0]}<ArrowRight size={15} aria-hidden="true" /></Link>
                      <Link to="/catering" onClick={event => animatedNavigate(event, '/catering')} className="lux-gold inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline">{copy.formatLinks[1]}<ArrowRight size={15} aria-hidden="true" /></Link>
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section id="table" className="lux-page-2 lux-line scroll-mt-24 border-y">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
            <SectionHeading text={copy.builderText}>{copy.builderTitle}</SectionHeading>
            <div className="mt-7 grid gap-8 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:gap-12">
              <div>
                <p id="new-year-guests" className="lux-gold text-xs font-medium uppercase tracking-[0.26em]">{copy.guestsLabel}</p>
                <div className="mt-3 flex items-center gap-4" role="group" aria-labelledby="new-year-guests">
                  <button type="button" onClick={() => setGuests(value => clampNewYearGuests(value - 1))} disabled={guests <= NEW_YEAR_MIN_GUESTS} aria-label={copy.fewer} className="lux-chip flex h-12 w-12 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"><Minus size={18} aria-hidden="true" /></button>
                  <p aria-live="polite" className="zk-serif lux-title min-w-[7.5rem] whitespace-nowrap text-center text-[30px] font-semibold leading-none tabular-nums">{copy.guestsUnit(guests)}</p>
                  <button type="button" onClick={() => setGuests(value => clampNewYearGuests(value + 1))} disabled={guests >= NEW_YEAR_MAX_GUESTS} aria-label={copy.more} className="lux-chip flex h-12 w-12 items-center justify-center rounded-full disabled:cursor-not-allowed disabled:opacity-50"><Plus size={18} aria-hidden="true" /></button>
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  {NEW_YEAR_GUEST_PRESETS.map(preset => (
                    <button key={preset} type="button" aria-pressed={guests === preset} onClick={() => setGuests(preset)} className="lux-chip inline-flex h-11 min-w-11 items-center justify-center rounded-full px-4 text-sm font-medium tabular-nums">{preset}</button>
                  ))}
                </div>
                <p className="lux-muted mt-3 text-sm font-light">{copy.largeParty}</p>

                <p id="new-year-style" className="lux-gold mt-8 text-xs font-medium uppercase tracking-[0.26em]">{copy.styleLabel}</p>
                <div className="mt-3 flex flex-col gap-2" role="group" aria-labelledby="new-year-style">
                  {NEW_YEAR_TABLES.map(entry => {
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
                    <ul className="mt-3">
                      {built.rows.map(row => {
                        const name = localizedItemText(row.item, 'name', lang)
                        return (
                          <li key={row.key} className="lux-line flex items-center gap-3 border-b py-3">
                            {row.item.image_url
                              ? <img src={row.item.image_url} alt="" loading="lazy" className="h-14 w-14 flex-shrink-0 rounded-xl object-cover" />
                              : <span className="lux-soft h-14 w-14 flex-shrink-0 rounded-xl" aria-hidden="true" />}
                            <div className="min-w-0 flex-1">
                              <Link to={row.path} onClick={event => animatedNavigate(event, row.path)} className="lux-title inline-flex min-h-11 items-center text-[15px] font-medium leading-snug hover:underline">{name}</Link>
                              <p className="lux-muted -mt-1.5 whitespace-nowrap text-xs tabular-nums">{row.quantity} × {money(row.price)}</p>
                            </div>
                            <p className="lux-title whitespace-nowrap text-sm font-semibold tabular-nums">{money(row.total)}</p>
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
