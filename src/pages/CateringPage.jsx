import React from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft, ArrowRight, Clock3, Instagram, MapPin, Phone, Plus, Send,
  Sparkles, Truck, UtensilsCrossed, WalletCards,
} from 'lucide-react'
import FestiveTableBuilder, { useFestiveTable } from '../components/FestiveTableBuilder'
import LanguageSwitcher from '../components/LanguageSwitcher'
import ThemeToggle from '../components/ThemeToggle'
import { getBrandLogo } from '../lib/brandLogo'
import { CATERING_EVENT } from '../lib/cateringContent'
import { festiveCopy, festiveSeo } from '../lib/festiveTables'
import { usePublicPageSeo } from '../lib/usePublicPageSeo'
import { useApp } from '../store/AppContext'
import heroImage from '../assets/brand/zarkebab-hero-kebab.webp'

const PHONE_DISPLAY = '+998 91-509-55-45'
const PHONE_HREF = 'tel:+998915095545'
const TELEGRAM_HREF = 'https://t.me/zarkebab'
const INSTAGRAM_HREF = 'https://www.instagram.com/zarkebab'

const BENEFIT_ICONS = [UtensilsCrossed, Sparkles, Truck, WalletCards]

function SectionHeading({ children, text = '' }) {
  return (
    <div className="max-w-3xl">
      <h2 className="zk-serif lux-title text-[34px] font-semibold leading-tight sm:text-[44px]">{children}</h2>
      {text && <p className="lux-muted mt-2 text-sm font-light leading-relaxed sm:text-base">{text}</p>}
    </div>
  )
}

// /catering: food Zar Kebab delivers to companies and events. The copy and the example orders live
// in src/lib/cateringContent.js; the calculator is the one the festive pages use, at live menu prices.
export default function CateringPage() {
  const navigate = useNavigate()
  const { state } = useApp()
  const lang = state.lang || 'ru'
  const copy = festiveCopy(CATERING_EVENT, lang)
  const tableState = useFestiveTable(CATERING_EVENT, lang)
  const seo = festiveSeo(CATERING_EVENT, lang)
  usePublicPageSeo({ url: CATERING_EVENT.url, lang, title: seo.title, description: seo.description, keywords: seo.keywords })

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
        <section className="lux-page-2 lux-line border-b">
          <div className="mx-auto grid max-w-[1280px] gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center lg:gap-12">
            <div>
              <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.eyebrow}</p>
              <h1 className="zk-serif lux-title mt-3 text-[40px] font-semibold leading-[1.02] sm:text-[60px]">{copy.title}</h1>
              <p className="lux-body mt-4 max-w-2xl text-base font-light leading-relaxed sm:text-lg">{copy.intro}</p>
              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <a href="#calculator" className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold">{copy.buildCta}<ArrowRight size={17} aria-hidden="true" /></a>
                <a href={PHONE_HREF} className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold"><Phone size={17} aria-hidden="true" />{copy.call}</a>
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
                <p className="lux-gold text-xs font-medium uppercase tracking-[0.2em]">{copy.teamsLabel}</p>
                <p className="zk-serif lux-title text-[22px] font-semibold leading-tight">{copy.teams}</p>
              </div>
            </div>
          </div>
        </section>

        <section id="calculator" className="scroll-mt-24">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
            <SectionHeading text={copy.builderText}>{copy.builderTitle}</SectionHeading>
            <FestiveTableBuilder event={CATERING_EVENT} lang={lang} state={tableState} onNavigate={animatedNavigate} />
            <Link to="/corporate-sets" onClick={event => animatedNavigate(event, '/corporate-sets')} className="lux-gold mt-6 inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold hover:underline">
              {copy.setsLink}<ArrowRight size={15} aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section id="services" className="lux-page-2 lux-line scroll-mt-24 border-y">
          <div className="mx-auto max-w-[1280px] px-4 py-12 sm:px-6 sm:py-16">
            <SectionHeading>{copy.servicesTitle}</SectionHeading>
            <ol className="mt-5 grid gap-x-10 md:grid-cols-2">
              {copy.services.map(([title, text], index) => (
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
          <SectionHeading>{copy.benefitsTitle}</SectionHeading>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {copy.benefits.map(([title, text], index) => {
              const Icon = BENEFIT_ICONS[index]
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

        <section id="faq" className="mx-auto grid max-w-[1280px] scroll-mt-24 gap-x-12 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
          <SectionHeading>{copy.faqTitle}</SectionHeading>
          <div className="mt-5 lg:mt-0">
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
              <a href={INSTAGRAM_HREF} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 hover:underline"><Instagram size={16} aria-hidden="true" className="lux-gold" />@zarkebab</a>
            </div>
          </div>
        </section>
      </main>
    </div>
  )
}
