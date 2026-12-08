import React, { useEffect, useRef } from 'react'
import { ChevronRight, Clock3, Instagram, MapPin, Phone, Send, X } from 'lucide-react'
import ThemeToggle from './ThemeToggle'
import { useRestaurantOpen } from './PublicVisit'
import { festiveCopy } from '../lib/festiveTables'

const COPY = {
  uz: { openNow: 'Hozir ochiq', closedNow: 'Hozir yopiq', title: 'Bo‘limlar', close: 'Yopish', theme: 'Mavzu', info: 'Restoran haqida' },
  ru: { openNow: 'Сейчас открыто', closedNow: 'Сейчас закрыто', title: 'Разделы', close: 'Закрыть', theme: 'Тема', info: 'О ресторане' },
  en: { openNow: 'Open now', closedNow: 'Closed now', title: 'Sections', close: 'Close', theme: 'Theme', info: 'About the restaurant' },
}

function OpenStatus({ lang, className = '' }) {
  const copy = COPY[lang] || COPY.en
  const open = useRestaurantOpen()
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap font-semibold ${className}`}>
      <span aria-hidden="true" className={`h-2 w-2 flex-shrink-0 rounded-full ${open ? 'bg-[#1d7a52]' : 'bg-[var(--lux-muted)]'}`} />
      {open ? copy.openNow : copy.closedNow}
    </span>
  )
}

/**
 * Desktop strip above the site navigation: whether the restaurant is open, its hours and address
 * on the left, vacancies, Telegram and the phone number on the right. Phones get the same facts in
 * PublicSiteMenuSheet.
 */
export function PublicUtilityBar({ lang, siteCopy, contacts, onOpenMap, onOpenVacancies }) {
  return (
    <div className="lux-title hidden h-9 items-center justify-between gap-6 text-[13px] lg:flex" aria-label={(COPY[lang] || COPY.en).info} role="group">
      <div className="flex min-w-0 items-center gap-5">
        <OpenStatus lang={lang} />
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap tabular-nums"><Clock3 size={14} aria-hidden="true" className="lux-gold flex-shrink-0" />{siteCopy.hours}</span>
        <a href={contacts.location.googleMapsHref} target="_blank" rel="noreferrer" onClick={onOpenMap} className="-my-1 inline-flex min-h-11 min-w-0 items-center gap-1.5 hover:underline">
          <MapPin size={14} aria-hidden="true" className="lux-gold flex-shrink-0" /><span className="truncate">{contacts.location.label}</span>
        </a>
      </div>
      <div className="flex flex-shrink-0 items-center gap-5">
        <a href="/vacancies" onClick={onOpenVacancies} className="-my-1 inline-flex min-h-11 items-center whitespace-nowrap hover:underline">{siteCopy.vacancies}</a>
        <a href={contacts.telegram.href} target="_blank" rel="noreferrer" className="-my-1 inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap hover:underline">
          <Send size={14} aria-hidden="true" className="lux-gold flex-shrink-0" />{contacts.telegram.label}
        </a>
        <a href={contacts.phone.href} className="-my-1 inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap font-semibold tabular-nums hover:underline">
          <Phone size={14} aria-hidden="true" className="lux-gold flex-shrink-0" />{contacts.phone.label}
        </a>
      </div>
    </div>
  )
}

/**
 * Phone and tablet site menu: every section of the site, the holiday in season, opening hours and
 * the ways to reach the restaurant in one sheet. `links` is [{ key, href, label, onClick, current, accent }].
 */
export function PublicSiteMenuSheet({ open, lang, siteCopy, contacts, links, festive, onOpenFestive, onOpenMap, onClose }) {
  const copy = COPY[lang] || COPY.en
  const closeRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    closeRef.current?.focus({ preventScroll: true })
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function closeOnEscape(event) {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [open, onClose])

  if (!open) return null

  const follow = handler => event => {
    onClose()
    handler?.(event)
  }
  const rowClass = 'lux-title flex min-h-12 items-center justify-between gap-3 rounded-2xl px-4 text-[15px] font-medium'

  return (
    // The panel opens from the top-left corner, under the button that opened it, at every width.
    <div className="fixed inset-0 z-dialog flex items-start justify-start p-3" role="presentation" onClick={onClose} style={{ background: 'rgb(15 11 8 / 45%)' }}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={copy.title}
        onClick={event => event.stopPropagation()}
        className="lux-glass lux-menu-panel flex max-h-full w-full max-w-[440px] flex-col rounded-[28px] p-3"
      >
        <div className="flex flex-shrink-0 items-center justify-between gap-3 pl-3">
          <div className="min-w-0 text-[13px]">
            <OpenStatus lang={lang} className="lux-title" />
            <p className="lux-muted whitespace-nowrap tabular-nums">{siteCopy.hours}</p>
          </div>
          <div className="flex flex-shrink-0 items-center gap-2">
            <ThemeToggle lang={lang} variant="lux" className="!h-11 !w-11" />
            <button ref={closeRef} type="button" onClick={onClose} aria-label={copy.close} className="lux-chip lux-chip-static flex h-11 w-11 items-center justify-center rounded-full"><X size={18} aria-hidden="true" /></button>
          </div>
        </div>

        <div className="mt-2 min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <nav aria-label={copy.title} className="space-y-1">
            {festive && (
              <a href={festive.route} onClick={follow(event => onOpenFestive(event, festive.route))} className={`lux-soft ${rowClass}`}>
                <span className="lux-gold font-semibold">{festiveCopy(festive, lang).promoTitle}</span>
                <ChevronRight size={17} aria-hidden="true" className="lux-gold flex-shrink-0" />
              </a>
            )}
            {links.map(link => (
              <a key={link.key} href={link.href} onClick={follow(link.onClick)} aria-current={link.current ? 'page' : undefined} className={rowClass}>
                <span className={link.current ? 'lux-gold font-semibold' : ''}>{link.label}</span>
                <ChevronRight size={17} aria-hidden="true" className="lux-muted flex-shrink-0" />
              </a>
            ))}
          </nav>

          <div className="lux-line lux-body mt-2 border-t px-4 pt-2 text-sm">
            <a href={contacts.phone.href} className="zk-serif lux-title flex min-h-12 items-center gap-2.5 text-[24px] font-semibold tabular-nums"><Phone size={17} aria-hidden="true" className="lux-gold flex-shrink-0" />{contacts.phone.label}</a>
            <a href={contacts.location.googleMapsHref} target="_blank" rel="noreferrer" onClick={follow(onOpenMap)} className="flex min-h-11 items-center gap-2.5"><MapPin size={16} aria-hidden="true" className="lux-gold flex-shrink-0" />{contacts.location.label}</a>
            <a href={contacts.telegram.href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2.5"><Send size={16} aria-hidden="true" className="lux-gold flex-shrink-0" />{contacts.telegram.label}</a>
            <a href={contacts.instagram.href} target="_blank" rel="noreferrer" className="flex min-h-11 items-center gap-2.5"><Instagram size={16} aria-hidden="true" className="lux-gold flex-shrink-0" />{contacts.instagram.label}</a>
          </div>
        </div>
      </div>
    </div>
  )
}
