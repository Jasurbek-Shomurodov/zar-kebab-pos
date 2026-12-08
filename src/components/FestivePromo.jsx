import React from 'react'
import { ArrowRight } from 'lucide-react'
import { FESTIVE_DECOR } from './FestiveDecor'
import { festiveCopy } from '../lib/festiveTables'

// The big holiday invitation on the home page photo. It shows whichever festive event is in season
// (src/lib/festiveEvents.js) and disappears by itself when the season ends. It sits on a dark photo
// in both themes, so its colours are fixed like the rest of the hero.
export default function FestivePromo({ event, lang, onOpen, className = '' }) {
  const copy = festiveCopy(event, lang)
  const Decor = FESTIVE_DECOR[event.decor]
  const daysLeft = event.daysUntil()
  return (
    <a
      href={event.route}
      onClick={onOpen}
      className={`group relative block overflow-hidden rounded-[28px] border border-[#E7C98F]/45 bg-[#14110E]/60 px-5 pb-5 pt-9 text-white shadow-[0_18px_50px_rgb(0_0_0/45%)] backdrop-blur-md transition-colors hover:border-[#E7C98F]/80 sm:px-7 sm:pb-7 sm:pt-11 ${className}`}
    >
      {Decor && <Decor className="text-[#E7C98F]" />}
      <p className="text-xs font-medium uppercase tracking-[0.26em] text-[#E7C98F]">{copy.eyebrow(event.yearFor())}</p>
      <p className="zk-serif mt-2 text-[34px] font-semibold leading-[1.02] sm:text-[48px]">{copy.promoTitle}</p>
      <p className="mt-2 hidden text-sm font-light leading-relaxed text-white/85 sm:block sm:text-base">{copy.promoText}</p>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 sm:mt-5">
        <span className="lux-primary inline-flex h-11 items-center gap-2 rounded-full px-6 text-sm font-semibold tracking-wide sm:h-12 sm:px-7">
          {copy.buildCta}<ArrowRight size={17} aria-hidden="true" className="transition-transform duration-150 group-hover:translate-x-0.5" />
        </span>
        <span className="text-right">
          <span className="block text-xs font-medium uppercase tracking-[0.2em] text-[#E7C98F]">{daysLeft > 0 ? copy.countdownLabel : copy.countdownArrived}</span>
          {daysLeft > 0 && <span className="zk-serif block text-[26px] font-semibold leading-none tabular-nums sm:text-[30px]">{copy.countdownDays(daysLeft)}</span>}
        </span>
      </div>
    </a>
  )
}
