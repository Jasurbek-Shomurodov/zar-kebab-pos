import React from 'react'
import { ArrowRight, Phone } from 'lucide-react'
import CorporateWeekMenu from './CorporateWeekMenu'
import FestiveTableBuilder, { useFestiveTable } from './FestiveTableBuilder'
import { CORPORATE_SETS_EVENT } from '../lib/corporateSetsContent'
import { festiveCopy } from '../lib/festiveTables'

const PHONE_HREF = 'tel:+998915095545'

// Top of /corporate-sets, in the style of the festive pages: a centred hero with the sets as plates,
// the chef's two-week menu (CorporateWeekMenu), then the team calculator (one set a person, at the prices the menu shows). The sets themselves
// follow below as the menu's own cards. `onNavigate(event, path)` opens a set with the page's
// transition; `listId` is the element the "all sets" button scrolls to.
export default function CorporateSetsIntro({ lang, onNavigate, listId }) {
  const copy = festiveCopy(CORPORATE_SETS_EVENT, lang)
  const tableState = useFestiveTable(CORPORATE_SETS_EVENT, lang)
  const { menuStatus, built } = tableState
  const plates = built.rows.filter(row => row.item.image_url).slice(0, 6)

  return (
    <>
      <section className="lux-page-2 lux-line relative overflow-hidden border-b">
        <div className="mx-auto flex max-w-[960px] flex-col items-center px-4 pb-10 pt-10 text-center sm:px-6 sm:pb-14 sm:pt-16">
          <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.eyebrow}</p>
          <h1 className="zk-serif lux-title mt-3 text-[40px] font-semibold leading-[1.02] sm:text-[64px]">{copy.title}</h1>
          <p className="lux-body mt-4 max-w-2xl text-base font-light leading-relaxed sm:text-lg">{copy.intro}</p>
          <div className="mt-7 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <a href="#team-order" className="lux-primary inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold">{copy.buildCta}<ArrowRight size={17} aria-hidden="true" /></a>
            <a href={`#${listId}`} className="lux-cta inline-flex h-12 items-center justify-center rounded-full px-7 text-sm font-semibold">{copy.seeSets}</a>
            {/* Phones and tablets already have Call in the bar at the bottom of the screen. */}
            <a href={PHONE_HREF} className="lux-cta inline-flex h-12 items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold max-lg:hidden"><Phone size={17} aria-hidden="true" />{copy.call}</a>
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-2 text-xs font-medium">
            {copy.tags.map(tag => (
              <li key={tag} className="lux-chip lux-chip-static inline-flex items-center rounded-full px-3 py-2">{tag}</li>
            ))}
          </ul>
          {/* The chosen selection as plates; the menu loads once and the plates follow the choice. */}
          {menuStatus !== 'error' && (
            <div aria-hidden="true" className="mt-9 flex min-h-20 justify-center pl-4 sm:min-h-28 sm:pl-6">
              {menuStatus === 'loading'
                ? [0, 1, 2, 3].map(plate => <span key={plate} className="zk-shimmer -ml-4 h-20 w-20 flex-shrink-0 !rounded-full sm:-ml-6 sm:h-28 sm:w-28" />)
                : plates.map((row, index) => <img key={row.key} src={row.item.image_url} alt="" className={`lux-line -ml-4 h-20 w-20 flex-shrink-0 rounded-full border-2 object-cover sm:-ml-6 sm:h-28 sm:w-28 ${index > 3 ? 'max-sm:hidden' : ''}`} />)}
            </div>
          )}
        </div>
      </section>

      <CorporateWeekMenu lang={lang} calculatorHref="#team-order" />

      <section id="team-order" className="lux-line scroll-mt-28 border-b">
        <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 sm:py-14">
          <div className="max-w-3xl">
            <h2 className="zk-serif lux-title text-[34px] font-semibold leading-tight sm:text-[44px]">{copy.builderTitle}</h2>
            <p className="lux-muted mt-2 text-sm font-light leading-relaxed sm:text-base">{copy.builderText}</p>
          </div>
          <FestiveTableBuilder event={CORPORATE_SETS_EVENT} lang={lang} state={tableState} onNavigate={onNavigate} />
        </div>
      </section>
    </>
  )
}
