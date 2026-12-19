import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Pause, Play } from 'lucide-react'
import { CORPORATE_MEALS, CORPORATE_WEEK_COPY, corporateMenuDayIndex, corporateMenuDays } from '../lib/corporateWeekMenu'

// The chef's two-week menu on /corporate-sets: today's three meals with a day picker, a slow
// carousel of day cards, then the meal plans and how delivery works. The carousel is a real
// scrolling row, so the wheel, a trackpad, a swipe and a mouse drag all move it; it drifts by itself
// only while nobody is touching, hovering or focusing it, and never under reduced motion. Names only: no price is shown here, the calculator below uses the menu's prices.
// The language only changes the words; the chosen day and the pause stay as they are.
const DRIFT_PX_PER_MS = 0.045
const DRAG_THRESHOLD_PX = 6
const TOUCH_RESUME_MS = 2500

// Drives the row: the drift, the seamless wrap between its two copies, and dragging with a mouse.
function useDayCarousel(paused) {
  const scrollerRef = useRef(null)
  const pausedRef = useRef(paused)
  pausedRef.current = paused

  useEffect(() => {
    const scroller = scrollerRef.current
    if (!scroller) return undefined
    const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')
    const still = () => Boolean(reduceMotion?.matches)
    const half = () => scroller.scrollWidth / 2
    let hovered = false
    let touched = false
    let drag = null
    let suppressClick = false
    let touchTimer = 0
    let frame = 0
    let last = 0
    let carry = 0

    const wrap = () => {
      if (still()) return
      const loop = half()
      if (loop <= 0) return
      if (scroller.scrollLeft >= loop) scroller.scrollLeft -= loop
      else if (scroller.scrollLeft <= 0 && (drag || touched || hovered)) scroller.scrollLeft += loop
    }
    const tick = time => {
      const held = pausedRef.current || hovered || touched || drag || scroller.querySelector(':focus-visible')
      if (last && !held && !still()) {
        carry += Math.min(time - last, 64) * DRIFT_PX_PER_MS
        const step = Math.trunc(carry)
        if (step) {
          carry -= step
          scroller.scrollLeft += step
          wrap()
        }
      }
      last = time
      frame = requestAnimationFrame(tick)
    }

    const onEnter = event => { if (event.pointerType === 'mouse') hovered = true }
    const onLeave = event => { if (event.pointerType === 'mouse') hovered = false }
    const onDown = event => {
      if (event.pointerType === 'mouse') {
        if (event.button === 0) drag = { x: event.clientX, left: scroller.scrollLeft, moved: false }
        return
      }
      touched = true
      window.clearTimeout(touchTimer)
    }
    const onMove = event => {
      if (!drag) return
      const distance = event.clientX - drag.x
      if (!drag.moved && Math.abs(distance) < DRAG_THRESHOLD_PX) return
      if (!drag.moved) {
        drag.moved = true
        scroller.setPointerCapture?.(event.pointerId)
        scroller.dataset.dragging = 'true'
      }
      const loop = half()
      const next = drag.left - distance
      scroller.scrollLeft = still() || loop <= 0 ? next : ((next % loop) + loop) % loop
    }
    const onUp = event => {
      if (event.pointerType !== 'mouse') {
        touchTimer = window.setTimeout(() => { touched = false }, TOUCH_RESUME_MS)
        return
      }
      if (drag?.moved) {
        suppressClick = true
        window.setTimeout(() => { suppressClick = false }, 0)
        scroller.releasePointerCapture?.(event.pointerId)
        delete scroller.dataset.dragging
      }
      drag = null
    }
    // A drag that ends over a card must not open that day.
    const onClick = event => {
      if (!suppressClick) return
      event.preventDefault()
      event.stopPropagation()
    }

    scroller.addEventListener('pointerenter', onEnter)
    scroller.addEventListener('pointerleave', onLeave)
    scroller.addEventListener('pointerdown', onDown)
    scroller.addEventListener('pointermove', onMove)
    scroller.addEventListener('pointerup', onUp)
    scroller.addEventListener('pointercancel', onUp)
    scroller.addEventListener('scroll', wrap, { passive: true })
    scroller.addEventListener('click', onClick, true)
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      window.clearTimeout(touchTimer)
      scroller.removeEventListener('pointerenter', onEnter)
      scroller.removeEventListener('pointerleave', onLeave)
      scroller.removeEventListener('pointerdown', onDown)
      scroller.removeEventListener('pointermove', onMove)
      scroller.removeEventListener('pointerup', onUp)
      scroller.removeEventListener('pointercancel', onUp)
      scroller.removeEventListener('scroll', wrap)
      scroller.removeEventListener('click', onClick, true)
    }
  }, [])

  return scrollerRef
}

export default function CorporateWeekMenu({ lang, calculatorHref }) {
  const copy = CORPORATE_WEEK_COPY[lang] || CORPORATE_WEEK_COPY.ru
  const days = useMemo(() => corporateMenuDays(lang), [lang])
  const [todayIndex] = useState(() => corporateMenuDayIndex())
  const [selected, setSelected] = useState(todayIndex)
  const [paused, setPaused] = useState(false)
  const todayRef = useRef(null)
  const scrollerRef = useDayCarousel(paused)
  const day = days[selected]
  const weekStart = day.week === 1 ? 0 : 7

  const openDay = index => {
    setSelected(index)
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    todayRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' })
  }

  const dayCard = (item, copyIndex) => (
    <li key={`${copyIndex}-${item.index}`} className="lux-day-card flex-shrink-0">
      <button
        type="button"
        tabIndex={copyIndex ? -1 : 0}
        aria-label={copy.openDay(item.weekday, item.week)}
        aria-pressed={item.index === selected}
        onClick={() => openDay(item.index)}
        draggable={false}
        className="lux-glass block h-full w-[236px] select-none rounded-2xl p-4 text-left sm:w-[264px] sm:p-5"
      >
        <span className="flex items-baseline justify-between gap-3">
          <span className="lux-title text-sm font-semibold">{item.weekday}</span>
          <span className="lux-muted whitespace-nowrap text-xs">{item.index === todayIndex ? copy.today : copy.week(item.week)}</span>
        </span>
        {CORPORATE_MEALS.map(mealKey => (
          <span key={mealKey} className="lux-line mt-3 block border-t pt-3">
            <span className="lux-gold block text-xs font-medium uppercase tracking-[0.14em]">{copy.meals[mealKey]}</span>
            <span className="lux-body mt-1 block text-sm leading-snug">{item.meals[mealKey].main}</span>
          </span>
        ))}
      </button>
    </li>
  )

  return (
    <>
      <section ref={todayRef} id="chef-menu" className="lux-line scroll-mt-28 border-b">
        <div className="mx-auto max-w-[1280px] px-4 py-10 sm:px-6 sm:py-14">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.todayEyebrow}</p>
              <h2 className="zk-serif lux-title mt-2 text-[34px] font-semibold leading-tight sm:text-[44px]">{selected === todayIndex ? copy.todayTitle : `${day.weekday} · ${copy.week(day.week)}`}</h2>
              <p className="lux-muted mt-2 text-sm font-light leading-relaxed sm:text-base">{copy.todayText}</p>
            </div>
            <div role="group" aria-label={copy.weekEyebrow} className="flex gap-2">
              {[1, 2].map(week => (
                <button key={week} type="button" aria-pressed={day.week === week} onClick={() => setSelected((selected % 7) + (week - 1) * 7)} className="lux-chip inline-flex h-11 items-center justify-center rounded-full px-4 text-sm font-medium">{copy.week(week)}</button>
              ))}
            </div>
          </div>

          <div role="group" aria-label={copy.dayPicker} className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            {days.slice(weekStart, weekStart + 7).map(item => (
              <button key={item.index} type="button" aria-pressed={item.index === selected} onClick={() => setSelected(item.index)} className="lux-chip inline-flex h-11 flex-shrink-0 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium">
                {item.weekday}
                {item.index === todayIndex && <span className="text-xs font-normal opacity-80">· {copy.today}</span>}
              </button>
            ))}
          </div>

          <div className="mt-5 grid gap-3 sm:gap-4 md:grid-cols-3">
            {CORPORATE_MEALS.map(mealKey => (
              <article key={mealKey} className="lux-glass rounded-2xl p-5 sm:p-6">
                <p className="lux-gold text-xs font-medium uppercase tracking-[0.18em]">{copy.meals[mealKey]}</p>
                <h3 className="lux-title mt-2 text-xl font-semibold leading-snug sm:text-[22px]">{day.meals[mealKey].main}</h3>
                <ul className="lux-line mt-4 space-y-2 border-t pt-4">
                  {day.meals[mealKey].sides.map(side => (
                    <li key={side} className="lux-body flex gap-2 text-sm leading-snug"><span aria-hidden="true" className="lux-gold">+</span>{side}</li>
                  ))}
                </ul>
              </article>
            ))}
          </div>

          <dl className="lux-soft mt-4 grid overflow-hidden rounded-2xl sm:grid-cols-2 lg:grid-cols-4">
            {copy.facts.map(([figure, text]) => (
              <div key={figure} className="lux-line border-b p-5 last:border-b-0 sm:[&:nth-last-child(-n+2)]:border-b-0 lg:border-b-0 lg:border-r lg:last:border-r-0">
                <dt className="lux-title text-lg font-semibold leading-snug">{figure}</dt>
                <dd className="lux-muted mt-1 text-sm leading-snug">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="lux-page-2 lux-line overflow-hidden border-b">
        <div className="mx-auto max-w-[1280px] px-4 pt-10 sm:px-6 sm:pt-14">
          <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.weekEyebrow}</p>
          <h2 className="zk-serif lux-title mt-2 text-[34px] font-semibold leading-tight sm:text-[44px]">{copy.weekTitle}</h2>
          <p className="lux-muted mt-2 max-w-2xl text-sm font-light leading-relaxed sm:text-base">{copy.weekText}</p>
        </div>
        <div ref={scrollerRef} className="lux-day-marquee mt-6 py-6">
          <div className="lux-day-track">
            <ul aria-label={copy.carouselLabel} className="flex gap-4 pr-4 sm:gap-5 sm:pr-5">{days.map(item => dayCard(item, 0))}</ul>
            {/* A second copy makes the loop seamless; it is hidden from readers and the keyboard. */}
            <ul aria-hidden="true" className="lux-day-track-copy flex gap-4 pr-4 sm:gap-5 sm:pr-5">{days.map(item => dayCard(item, 1))}</ul>
          </div>
        </div>
        <div className="lux-day-pause flex justify-center pb-10 sm:pb-14">
          <button type="button" aria-pressed={paused} onClick={() => setPaused(value => !value)} className="lux-cta inline-flex h-11 items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold">
            {paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            {paused ? copy.play : copy.pause}
          </button>
        </div>
      </section>

      <section className="lux-line border-b">
        <div className="mx-auto grid max-w-[1280px] gap-10 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-2 lg:gap-14">
          <div>
            <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.plansEyebrow}</p>
            <h2 className="zk-serif lux-title mt-2 text-[34px] font-semibold leading-tight sm:text-[44px]">{copy.plansTitle}</h2>
            <ul className="mt-5">
              {copy.plans.map(([figure, title, text]) => (
                <li key={figure} className="lux-line flex items-center gap-5 border-t py-4">
                  <span aria-hidden="true" className="zk-serif lux-gold w-10 flex-shrink-0 text-center text-[44px] font-semibold leading-none">{figure}</span>
                  <span>
                    <span className="lux-title block text-base font-semibold">{title}</span>
                    <span className="lux-muted mt-0.5 block text-sm leading-snug">{text}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="lux-body lux-line border-t pt-4 text-sm font-medium">{copy.plansNote}</p>
          </div>
          <div>
            <p className="lux-gold text-xs font-medium uppercase tracking-[0.3em]">{copy.stepsEyebrow}</p>
            <h2 className="zk-serif lux-title mt-2 text-[34px] font-semibold leading-tight sm:text-[44px]">{copy.stepsTitle}</h2>
            <ol className="mt-5">
              {copy.steps.map(([title, text], index) => (
                <li key={title} className="lux-line flex gap-5 border-t py-4">
                  <span aria-hidden="true" className="zk-serif lux-gold w-10 flex-shrink-0 text-center text-2xl italic leading-tight tabular-nums">{String(index + 1).padStart(2, '0')}</span>
                  <span>
                    <span className="lux-title block text-base font-semibold">{title}</span>
                    <span className="lux-muted mt-0.5 block text-sm leading-snug">{text}</span>
                  </span>
                </li>
              ))}
            </ol>
            <a href={calculatorHref} className="lux-primary mt-2 inline-flex h-12 w-full items-center justify-center gap-2 rounded-full px-7 text-sm font-semibold sm:w-auto">{copy.trialCta}<ArrowRight size={17} aria-hidden="true" /></a>
          </div>
        </div>
      </section>
    </>
  )
}
