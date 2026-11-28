import React, { useEffect, useState } from 'react'
import { ArrowLeft, ArrowUpRight, Check, Clock3, Copy, LayoutGrid, Minus, Phone, Play, Plus, UtensilsCrossed, X } from 'lucide-react'
import { getCategoryName, getItemDesc, getItemName, t } from '../lib/i18n'
import { formatCurrency } from '../lib/formatCurrency'
import { gramsLabel, kcalLabel, millilitresLabel, servesLabel } from '../lib/nutrition'
import { getMenuOptionPricing, getSelectedMenuBasePrice } from '../lib/menuPricing'
import { getMenuItemPublicUrl } from '../lib/menuLinks'
import { getMenuItemMediaUrls, isMenuVideoUrl } from '../lib/menuMedia'
import { menuPrepTimeLabel } from '../lib/menuPrepTime'
import { menuTimeWindowLabel } from '../lib/menuItems'
import { calculateUnitPrice, normalizePriceMode } from '../lib/priceModes'
import {
  changeMenuQuantity,
  formatMenuQuantity,
  isMenuItemSoldByWeight,
  menuPriceUnitSuffix,
  menuQuantityStep,
  normalizeMenuQuantity,
} from '../lib/menuSaleUnits'
import MenuMedia from './MenuMedia'
import { useTheme } from '../lib/theme'

function MenuImageFallback({ iconSize = 32, active = false }) {
  return (
    <div className="flex h-full w-full items-center justify-center bg-orange-50">
      <UtensilsCrossed size={iconSize} className={active ? 'text-[#ff4d00]' : 'text-orange-300'} />
    </div>
  )
}

function SafeMenuImage({
  src,
  alt,
  className = '',
  fallbackIconSize = 32,
  active = false,
  loading = 'lazy',
  fetchPriority,
  controls = false,
  autoPlay = true,
  containerClassName = '',
}) {
  return (
    <MenuMedia
      src={src}
      alt={alt}
      className={className}
      containerClassName={containerClassName}
      loading={loading}
      fetchPriority={fetchPriority}
      controls={controls}
      autoPlay={autoPlay}
      fallback={<MenuImageFallback iconSize={fallbackIconSize} active={active} />}
    />
  )
}

function plainMenuText(text) {
  return String(text || '').replace(/\*\*(.*?)\*\*/g, '$1').replace(/\s+/g, ' ').trim()
}

function FadingMenuDescription({ text, className = '' }) {
  const value = plainMenuText(text)
  if (!value) return null

  return (
    <p
      title={value}
      className={`overflow-hidden whitespace-nowrap ${className}`}
      style={{
        WebkitMaskImage: 'linear-gradient(90deg, #000 0%, #000 calc(100% - 34px), transparent 100%)',
        maskImage: 'linear-gradient(90deg, #000 0%, #000 calc(100% - 34px), transparent 100%)',
      }}
    >
      {value}
    </p>
  )
}

function FormattedMenuText({ text, fallback }) {
  const value = String(text || fallback || '')
  return value.split('\n').map((line, lineIndex) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
    return (
      <React.Fragment key={lineIndex}>
        {lineIndex > 0 && <br />}
        {parts.map((part, partIndex) => {
          const boldMatch = part.match(/^\*\*([^*]+)\*\*$/)
          return boldMatch
            ? <strong key={partIndex} className="font-black text-[#1F2937]">{boldMatch[1]}</strong>
            : <React.Fragment key={partIndex}>{part}</React.Fragment>
        })}
      </React.Fragment>
    )
  })
}

function localizedOptionText(value, lang, fallback = '') {
  if (!value || typeof value !== 'object') return fallback
  return value[`label_${lang}`] || value[`title_${lang}`] || value.label || value.title || value.name || fallback
}

export function getMenuItemOptionGroups(item, lang = 'en', { audience = 'public', includeUnavailable = false } = {}) {
  let raw = item?.option_groups ?? item?.optionGroups ?? []
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      raw = []
    }
  }
  if (!Array.isArray(raw)) return []
  return raw.map((group, groupIndex) => {
    const options = Array.isArray(group?.options) ? group.options : []
    return {
      id: String(group?.id || `group_${groupIndex + 1}`),
      title: localizedOptionText(group, lang, lang === 'uz' ? 'Variantlar' : lang === 'ru' ? 'Варианты' : 'Variants'),
      required: group?.required !== false,
      configured_options_count: options.length,
      options: options.map((option, optionIndex) => {
        const publicHidden = option?.public_hidden === true || option?.publicHidden === true
        const waiterHidden = option?.waiter_hidden === true || option?.waiterHidden === true
        const audienceVisible = audience === 'waiter' ? !waiterHidden : !publicHidden
        return {
          id: String(option?.id || `option_${optionIndex + 1}`),
          label: localizedOptionText(option, lang, String(option?.label || option?.name || '')),
          price: Math.max(0, Math.round(Number(option?.price ?? option?.variant_price ?? 0) || 0)),
          price_delta: Math.max(0, Math.round(Number(option?.price_delta ?? option?.priceDelta ?? 0) || 0)),
          stock_count: Math.max(0, Math.round(Number(option?.stock_count ?? option?.stockCount ?? 0) || 0)),
          available: option?.available !== false && audienceVisible,
          public_hidden: publicHidden,
          waiter_hidden: waiterHidden,
        }
      }).filter(option => option.label && (includeUnavailable || option.available)),
    }
  }).filter(group => group.configured_options_count > 0)
}

export function menuItemRequiresOptions(item, audience = 'public') {
  return getMenuItemOptionGroups(item, 'en', { audience }).some(group => group.required)
}

export function getOrderItemOptionLines(item, menuItem, lang = 'en') {
  const selectedOptions = item?.selected_options || item?.selectedOptions || {}
  const groups = getMenuItemOptionGroups(menuItem || item, lang, { includeUnavailable: true })
  const lines = selectedOptions && typeof selectedOptions === 'object'
    ? groups.map(group => {
        const selectedId = selectedOptions[group.id]
        const option = group.options.find(row => row.id === selectedId)
        return option?.label || ''
      }).filter(Boolean)
    : []

  if (lines.length > 0) return lines

  const notes = String(item?.notes || '')
  const noteMatches = [...notes.matchAll(/(?:Variants|Варианты|Variantlar)\s*:\s*([^:\n]+?)(?=(?:Variants|Варианты|Variantlar)\s*:|$|\n)/g)]
    .map(match => match[1].trim())
    .filter(Boolean)
  if (noteMatches.length > 0) return noteMatches

  const parentName = menuItem ? getItemName(menuItem, lang) : ''
  const rowName = String(item?.name || '').trim()
  const translatedNames = menuItem ? [menuItem.name_uz, menuItem.name_ru, menuItem.name_en]
    .map(normalizeComparableText)
    .filter(Boolean) : []
  if (translatedNames.includes(normalizeComparableText(rowName))) return []
  if (parentName && rowName && rowName !== parentName) return [rowName]

  return []
}

function normalizeComparableText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase()
}

export function getManualOrderNotes(item, menuItem, lang = 'en') {
  const notes = String(item?.notes || '')
  if (!notes) return ''
  const optionSet = new Set(getOrderItemOptionLines(item, menuItem, lang))
  return notes
    .split('\n')
    .filter(line => {
      const trimmed = line.trim()
      if (!trimmed) return false
      const optionText = trimmed.includes(':') ? trimmed.split(':').slice(1).join(':').trim() : trimmed
      return !optionSet.has(optionText)
    })
    .join('\n')
}

function optionNoteLine(groups, selectedOptions) {
  return groups.map(group => {
    const selectedId = selectedOptions[group.id]
    const option = group.options.find(item => item.id === selectedId)
    return option ? `${group.title}: ${option.label}` : ''
  }).filter(Boolean).join('\n')
}

async function copyTextToClipboard(text) {
  if (globalThis.navigator?.clipboard?.writeText) {
    try {
      await globalThis.navigator.clipboard.writeText(text)
      return
    } catch {
      // Some embedded browsers expose clipboard APIs but reject writes.
    }
  }
  const textarea = globalThis.document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.left = '-9999px'
  globalThis.document.body.appendChild(textarea)
  textarea.select()
  globalThis.document.execCommand('copy')
  globalThis.document.body.removeChild(textarea)
}

export function CategoryCard({ cat, active, onClick, lang, eager = false }) {
  const isAll = cat.id === 'all'
  const title = isAll
    ? (lang === 'uz' ? 'Barchasi' : lang === 'ru' ? 'Все' : 'All')
    : getCategoryName(cat, lang)

  return (
    <button
      onClick={onClick}
      className={`min-w-[124px] w-[124px] flex-shrink-0 overflow-hidden rounded-[20px] border-2 text-left transition-all active:scale-[0.98] ${
        active
          ? 'border-[#ff5a1f] bg-[#fff4ed] shadow-[0_8px_18px_rgba(255,90,31,0.16)]'
          : 'border-[#E5E7EB] bg-white shadow-sm hover:border-orange-200 hover:shadow-md'
      }`}
    >
      <div className={`aspect-square w-full overflow-hidden ${active ? 'bg-[#FFE8D8]' : 'bg-[#F3F4F6]'}`}>
        {isAll ? (
          <div className="h-full w-full flex items-center justify-center">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center ${active ? 'bg-[#ff5a1f]/15' : 'bg-white shadow-sm'}`}>
              <LayoutGrid size={24} className={active ? 'text-[#ff4d00]' : 'text-[#ff8a3d]'} />
            </div>
          </div>
        ) : cat.image_url ? (
          <SafeMenuImage
            src={cat.image_url}
            alt={title}
            className="h-full w-full object-cover object-center"
            fallbackIconSize={28}
            active={active}
            loading={eager ? 'eager' : 'lazy'}
            fetchPriority={eager ? 'high' : undefined}
          />
        ) : (
          <MenuImageFallback iconSize={28} active={active} />
        )}
      </div>

      <div className="min-h-[58px] px-2.5 py-2.5 text-center flex items-center justify-center">
        <p className={`line-clamp-2 text-sm font-extrabold leading-tight ${active ? 'text-[#ff4d00]' : 'text-[#1F2937]'}`}>
          {title}
        </p>
      </div>
    </button>
  )
}

export function ProductCard({ item, qty, onAdd, onIncrement, onDecrement, onOpenDetail, lang, readOnly = false, eager = false, formatPrice = formatCurrency, linkBasePath = '/menu', density = 'comfortable', compactMobileGrid = false, audience = readOnly ? 'public' : 'waiter', variant = 'default' }) {
  const inCart = !readOnly && qty > 0
  const unavailable = !readOnly && item?.available === false
  const [copied, setCopied] = useState(false)
  const kcal = kcalLabel(item, lang)
  const serves = servesLabel(item, lang)
  const grams = gramsLabel(item, lang)
  const millilitres = millilitresLabel(item, lang)
  const pricing = getMenuOptionPricing(item, getMenuItemOptionGroups(item, lang, { audience }))
  const priceUnit = menuPriceUnitSuffix(item, lang)
  const prepTime = menuPrepTimeLabel(item, lang)
  const hasVideo = isMenuVideoUrl(item.image_url)
  const showCompactPublicCard = readOnly
  const dense = !readOnly && density === 'compact'
  const labels = {
    copy: lang === 'uz' ? 'Havolani nusxalash' : lang === 'ru' ? 'Скопировать ссылку' : 'Copy link',
    copied: lang === 'uz' ? 'Nusxalandi' : lang === 'ru' ? 'Скопировано' : 'Copied',
    unavailable: lang === 'uz' ? 'Mavjud emas' : lang === 'ru' ? 'Недоступно' : 'Unavailable',
  }

  async function copyProductLink(event) {
    event.stopPropagation()
    await copyTextToClipboard(getMenuItemPublicUrl(item, globalThis.location?.origin, linkBasePath))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  function cartAnimationPayload(event) {
    const card = event.currentTarget.closest('[data-menu-product-card]')
    const source = card?.querySelector('[data-menu-product-image]') || event.currentTarget
    const rect = source.getBoundingClientRect()
    return {
      sourceRect: {
        left: rect.left,
        top: rect.top,
        width: rect.width,
        height: rect.height,
      },
      imageUrl: hasVideo ? '' : item.image_url || '',
      name: getItemName(item, lang),
    }
  }

  return (
    <>
    {compactMobileGrid && !readOnly && (
      <div data-menu-product-card className={`lux-glass flex h-full flex-col gap-1 rounded-xl p-2 sm:hidden ${inCart ? 'ring-2 ring-[#E2AB64]/70' : ''}`}>
        <button type="button" onClick={() => onOpenDetail(item)} className="flex min-h-11 w-full min-w-0 items-center gap-2 text-left">
          <span data-menu-product-image className="h-10 w-10 shrink-0 overflow-hidden rounded-lg" style={{ background: 'rgb(120 90 60 / 10%)' }}>
            <SafeMenuImage src={item.image_url} alt="" className="h-full w-full object-cover" loading={eager ? 'eager' : 'lazy'} fallbackIconSize={24} />
          </span>
          <span className="min-w-0">
            <span className="lux-title line-clamp-2 text-[13px] font-bold leading-tight">{getItemName(item, lang)}</span>

          </span>
        </button>
        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-1">
          <div className="min-w-[70px] flex-1">
            {pricing.discounted && <span className="lux-muted block whitespace-nowrap text-xs tabular-nums line-through">{formatPrice(pricing.oldPrice)}</span>}
            <span className={`mt-1 block whitespace-nowrap text-[13px] font-black leading-tight tabular-nums ${pricing.discounted ? 'lux-gold' : 'lux-title'}`}>
              {formatPrice(pricing.price)}{pricing.maxPrice > pricing.price ? ` – ${formatPrice(pricing.maxPrice)}` : ''}{priceUnit}
            </span>
          </div>
          <div className="ml-auto flex shrink-0 items-center">
          {inCart && <>
            <button type="button" aria-label={`${lang === 'ru' ? 'Уменьшить' : lang === 'uz' ? 'Kamaytirish' : 'Decrease'}: ${getItemName(item, lang)}`} onClick={() => onDecrement(item)} className="lux-chip lux-chip-static flex h-11 w-11 items-center justify-center rounded-lg"><Minus size={18} aria-hidden="true" /></button>
            <span className="lux-title min-w-5 px-1 text-center text-sm font-black tabular-nums">{formatMenuQuantity(qty, item)}</span>
          </>}
          <button type="button" disabled={unavailable} aria-label={`${unavailable ? labels.unavailable : lang === 'ru' ? 'Добавить' : lang === 'uz' ? "Qo'shish" : 'Add'}: ${getItemName(item, lang)}`} onClick={e => inCart ? onIncrement(item, cartAnimationPayload(e)) : onAdd(item, cartAnimationPayload(e))} className="lux-primary flex h-11 w-16 max-[359px]:w-14 items-center justify-center rounded-lg disabled:opacity-40"><Plus size={20} aria-hidden="true" /></button>
          </div>
        </div>
      </div>
    )}
    {variant === 'lux' && !readOnly ? (
      <LuxOrderCard
        item={item}
        qty={qty}
        onAdd={onAdd}
        onIncrement={onIncrement}
        onDecrement={onDecrement}
        onOpenDetail={onOpenDetail}
        lang={lang}
        eager={eager}
        formatPrice={formatPrice}
        audience={audience}
        cartAnimationPayload={cartAnimationPayload}
        className={compactMobileGrid ? 'max-sm:hidden' : ''}
      />
    ) : (
    <div
      data-menu-product-card
      onClick={() => onOpenDetail(item)}
      role="button"
      tabIndex={0}
      onKeyDown={e => e.key === 'Enter' && onOpenDetail(item)}
      className={`group flex h-full flex-col ${compactMobileGrid && !readOnly ? 'max-sm:hidden' : ''} overflow-hidden transition-all cursor-pointer select-none ${
        unavailable
          ? 'rounded-[18px] border-2 border-[#D1D5DB] bg-[#F3F4F6] shadow-none'
          : inCart
          ? 'rounded-[18px] border-2 border-[#ff5a00]/40 bg-white shadow-md shadow-orange-100/60'
          : showCompactPublicCard
            ? 'rounded-[16px] border border-[#E6EAF0] bg-white shadow-sm hover:-translate-y-0.5 hover:border-[#D8DEE8] hover:shadow-md sm:rounded-[18px]'
            : 'rounded-[18px] border-2 border-[#E5E7EB] bg-white shadow-sm hover:shadow-md hover:border-gray-200'
      }`}
    >
      <div data-menu-product-image className={`relative aspect-square w-full flex-shrink-0 overflow-hidden bg-orange-50 ${showCompactPublicCard ? 'rounded-b-[14px]' : ''}`}>
        <SafeMenuImage
          src={item.image_url}
          alt={getItemName(item, lang)}
          className={`h-full w-full object-cover object-center transition-all duration-300 ${unavailable ? 'grayscale opacity-55' : 'group-hover:scale-[1.02]'}`}
          fallbackIconSize={34}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : undefined}
        />
        {hasVideo && (
          <span className="pointer-events-none absolute left-2 top-2 inline-flex h-8 items-center gap-1 rounded-full border border-white/80 bg-black/55 px-2.5 text-[10px] font-black uppercase tracking-wide text-white shadow-sm backdrop-blur">
            <Play size={12} fill="currentColor" />
            Video
          </span>
        )}
        {unavailable && (
          <span className="pointer-events-none absolute bottom-2 left-2 rounded-full border border-white/80 bg-[#4B5563]/90 px-2.5 py-1 text-[10px] font-black uppercase tracking-wide text-white shadow-sm backdrop-blur">
            {labels.unavailable}
          </span>
        )}
        {inCart && (
          <div className="absolute top-2 right-2 bg-[#ff5a00] text-white text-[11px] font-black rounded-full w-6 h-6 flex items-center justify-center shadow">
            {formatMenuQuantity(qty, item)}
          </div>
        )}
        {readOnly && (
          <button
            type="button"
            onClick={copyProductLink}
            title={copied ? labels.copied : labels.copy}
            aria-label={copied ? labels.copied : labels.copy}
            className="absolute right-1.5 top-1.5 flex h-7 w-7 items-center justify-center rounded-full border border-white/80 bg-white/95 text-[#5B6472] shadow-sm backdrop-blur transition-colors hover:bg-[#fff4ed] hover:text-[#ff5a00] sm:right-2 sm:top-2 sm:h-8 sm:w-8"
          >
            {copied ? <Check size={16} /> : <Copy size={15} />}
          </button>
        )}
      </div>

      <div className={`${showCompactPublicCard ? 'p-2.5 pt-2 sm:p-3 sm:pt-2.5' : dense ? 'p-2.5' : 'p-3'} flex flex-col flex-1`}>
        <h3 className={`${showCompactPublicCard ? 'text-[13px] sm:text-[15px]' : dense ? 'text-[14px] mb-0.5 flex-1' : 'text-[15px] mb-1 flex-1'} font-bold ${unavailable ? 'text-[#6B7280]' : 'text-[#1F2937]'} line-clamp-2 leading-snug`}>
          {getItemName(item, lang)}
        </h3>
        <span className="mt-1 inline-flex w-fit items-center gap-1 rounded-full bg-amber-50 px-2 py-1 text-[11px] font-black text-amber-700 ring-1 ring-amber-200">
          <Clock3 size={12} /> {prepTime}
        </span>
        {showCompactPublicCard && getItemDesc(item, lang) && (
          <FadingMenuDescription text={getItemDesc(item, lang)} className="mt-0.5 min-h-[15px] text-[11px] leading-snug text-[#8A94A6] sm:min-h-[16px] sm:text-[12px]" />
        )}
        {!showCompactPublicCard && getItemDesc(item, lang) && (
          <FadingMenuDescription text={getItemDesc(item, lang)} className={`${dense ? 'text-[11px] mb-1' : 'text-[12px] mb-1.5'} text-[#9CA3AF]`} />
        )}
        <div className={`${showCompactPublicCard ? 'mt-auto mb-0 items-end pt-2' : dense ? 'mt-auto mb-2 items-start pt-1' : 'mt-auto mb-2.5 items-start pt-1'} flex justify-between gap-2`}>
          <div className="min-w-0">
            {pricing.discounted && (
              <p className={`${showCompactPublicCard ? 'text-[13px]' : 'text-[12px]'} font-bold text-[#9CA3AF] line-through`}>{formatPrice(pricing.oldPrice)}</p>
            )}
            <p className={`${unavailable ? 'text-[#6B7280]' : pricing.discounted ? 'text-red-600' : 'text-[#ff5a00]'} ${showCompactPublicCard ? 'text-[15px] sm:text-[19px]' : dense ? 'text-[15px]' : 'text-[16px]'} font-black tracking-tight`}>
              {formatPrice(pricing.price)}{pricing.maxPrice > pricing.price ? ` – ${formatPrice(pricing.maxPrice)}` : ''}{priceUnit}
            </p>
          </div>
          {!showCompactPublicCard && (grams || millilitres || kcal || serves) && (
            <div className="flex flex-wrap justify-end gap-1">
              {grams && (
                <span className={`rounded-full bg-[#F8FAFC] ${dense ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'} font-black text-[#64748B] ring-1 ring-[#E5E7EB]`}>
                  {grams}
                </span>
              )}
              {millilitres && (
                <span className={`rounded-full bg-[#F8FAFC] ${dense ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'} font-black text-[#64748B] ring-1 ring-[#E5E7EB]`}>
                  {millilitres}
                </span>
              )}
              {kcal && (
                <span className={`rounded-full bg-[#F8FAFC] ${dense ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'} font-black text-[#64748B] ring-1 ring-[#E5E7EB]`}>
                  {kcal}
                </span>
              )}
              {serves && (
                <span className={`rounded-full bg-[#F8FAFC] ${dense ? 'px-1.5 py-0.5 text-[10px]' : 'px-2 py-1 text-[11px]'} font-black text-[#64748B] ring-1 ring-[#E5E7EB]`}>
                  {serves}
                </span>
              )}
            </div>
          )}
        </div>

        {readOnly ? null : inCart ? (
          <div
            onClick={e => e.stopPropagation()}
            className={`flex items-center justify-between rounded-xl border px-2 py-1 ${unavailable ? 'border-[#D1D5DB] bg-[#E5E7EB]' : 'border-[#ff5a00]/20 bg-[#fff1e8]'}`}
          >
            <button
              onClick={e => { e.stopPropagation(); onDecrement(item) }}
              className="w-9 h-9 rounded-xl bg-white border border-[#E5E7EB] flex items-center justify-center hover:bg-red-50 hover:border-red-200 active:scale-90 transition-all shadow-sm"
            >
              <Minus size={14} className="text-[#6B7280]" />
            </button>
            <span className={`min-w-[24px] text-center text-[18px] font-black ${unavailable ? 'text-[#6B7280]' : 'text-[#ff5a00]'}`}>{formatMenuQuantity(qty, item)}</span>
            <button
              onClick={e => { e.stopPropagation(); onIncrement(item, cartAnimationPayload(e)) }}
              disabled={unavailable}
              className="w-9 h-9 rounded-xl bg-[#ff5a00] flex items-center justify-center hover:bg-[#cc4800] active:scale-90 transition-all shadow-sm disabled:cursor-not-allowed disabled:bg-[#9CA3AF] disabled:shadow-none"
            >
              <Plus size={14} className="text-white" />
            </button>
          </div>
        ) : (
          <button
            onClick={e => { e.stopPropagation(); onAdd(item, cartAnimationPayload(e)) }}
            disabled={unavailable}
            className="w-full rounded-xl bg-[#fff1e8] text-[#ff5a00] border border-[#ff5a00]/20 text-[13px] font-bold hover:bg-[#ff5a00] hover:text-white active:scale-95 transition-all flex items-center justify-center gap-1.5 disabled:cursor-not-allowed disabled:border-[#D1D5DB] disabled:bg-[#E5E7EB] disabled:text-[#6B7280]"
            style={{ height: dense ? '34px' : '40px' }}
          >
            {!unavailable && <Plus size={14} />}
            {unavailable ? labels.unavailable : lang === 'uz' ? "Qo'shish" : lang === 'ru' ? 'Добавить' : 'Add'}
          </button>
        )}
      </div>
    </div>
    )}
    </>
  )
}

function splitCurrency(text) {
  const match = String(text).match(/^(.*?)(\s*(?:UZS|USD|EUR|so'm|сум))$/i)
  return match ? [match[1], match[2]] : [String(text), '']
}

function EditorialPrice({ amount, formatPrice, className = '' }) {
  const [value, currency] = splitCurrency(formatPrice(amount))
  return (
    <span className={`whitespace-nowrap tabular-nums ${className}`}>
      {value}{currency && <span className="ml-0.5 text-[length:max(0.72em,12px)] font-normal tracking-wide opacity-75">{currency}</span>}
    </span>
  )
}

/** Dish photo with the name and subtitle on a frosted strip whose blur fades in from above. */
function LuxDishPhoto({ item, name, description, eager = false, discountPct = 0, dimmed = false, children = null }) {
  return (
    <div data-menu-product-image className="relative aspect-square w-full overflow-hidden rounded-[19px] sm:rounded-[22px]" style={{ background: 'rgb(120 90 60 / 10%)' }}>
      <SafeMenuImage
        src={item.image_url}
        alt={name}
        className={`h-full w-full object-cover object-center transition-transform duration-700 ease-out ${dimmed ? 'grayscale opacity-55' : 'group-hover:scale-[1.05]'}`}
        fallbackIconSize={34}
        loading={eager ? 'eager' : 'lazy'}
        fetchPriority={eager ? 'high' : undefined}
      />
      {/* The strip overhangs the photo by 12px on three sides: blur smears at its own edges,
          and the overhang keeps that smear outside the rounded photo frame. */}
      <div className="lux-photo-strip pointer-events-none absolute -inset-x-3 -bottom-3 px-[22px] pb-5 pt-5 sm:px-[26px] sm:pb-[22px] sm:pt-6">
        <h3 className="zk-serif line-clamp-2 text-[18px] font-semibold leading-[1.1] sm:text-[22px]">{name}</h3>
        {description && (
          <p className="lux-fade-text mt-1 text-[12px] font-light sm:text-[13px]">{description}</p>
        )}
      </div>
      {discountPct > 0 && (
        <span className="lux-on-photo pointer-events-none absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide sm:left-2.5 sm:top-2.5">
          −{discountPct}%
        </span>
      )}
      {children}
    </div>
  )
}

/** Weight or volume and calories on the left, price (old price stacked above) on the right. */
function LuxPriceRow({ item, lang, pricing, formatPrice }) {
  const priceUnit = menuPriceUnitSuffix(item, lang)
  const facts = [gramsLabel(item, lang) || millilitresLabel(item, lang), kcalLabel(item, lang), servesLabel(item, lang)].filter(Boolean)
  return (
    <div className="mt-auto flex flex-wrap items-end justify-between gap-x-3 gap-y-0.5 px-1.5 pb-1 pt-2.5 sm:px-2 sm:pb-1.5 sm:pt-3">
      {/* Facts wrap inside the card (a 140px card at 320 cannot hold weight, calories and servings on one line). */}
      <p className="lux-muted flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 pb-px text-xs sm:text-[12.5px]">
        {facts.map((fact, index) => (
          <span key={fact} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            {index > 0 && <span aria-hidden="true" className="h-[3px] w-[3px] rounded-full bg-current opacity-60" />}
            {fact}
          </span>
        ))}
      </p>
      <p className="lux-title ml-auto flex min-w-0 max-w-full flex-col items-end text-right text-[14px] font-semibold leading-tight sm:text-[15px]">
        {pricing.discounted && (
          <EditorialPrice amount={pricing.oldPrice} formatPrice={formatPrice} className="lux-muted text-xs font-normal line-through" />
        )}
        <span className={pricing.discounted ? 'lux-gold' : ''}>
          <EditorialPrice amount={pricing.price} formatPrice={formatPrice} />
          {pricing.maxPrice > pricing.price && <> <span className="whitespace-nowrap">– <EditorialPrice amount={pricing.maxPrice} formatPrice={formatPrice} /></span></>}
          {priceUnit && <span className="lux-muted text-[length:max(0.8em,12px)]">{priceUnit}</span>}
        </span>
      </p>
    </div>
  )
}

function discountPercent(pricing) {
  return pricing.discounted && pricing.oldPrice > 0 ? Math.round((1 - pricing.price / pricing.oldPrice) * 100) : 0
}

/** Public zarkebab.uz dish card: title, then subtitle (both on the photo), then price. Staff screens use ProductCard. */
export function PublicDishCard({ item, onOpenDetail, lang, eager = false, formatPrice = formatCurrency, linkBasePath = '/menu' }) {
  const [copied, setCopied] = useState(false)
  const pricing = getMenuOptionPricing(item, getMenuItemOptionGroups(item, lang, { audience: 'public' }))
  const name = getItemName(item, lang)
  const scheduleLabel = menuTimeWindowLabel(item, lang)
  const copyLabel = copied
    ? (lang === 'uz' ? 'Nusxalandi' : lang === 'ru' ? 'Скопировано' : 'Copied')
    : (lang === 'uz' ? 'Havolani nusxalash' : lang === 'ru' ? 'Скопировать ссылку' : 'Copy link')

  async function copyProductLink(event) {
    event.stopPropagation()
    await copyTextToClipboard(getMenuItemPublicUrl(item, globalThis.location?.origin, linkBasePath))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <article
      data-menu-product-card
      onClick={event => onOpenDetail(item, event.currentTarget.querySelector('[data-menu-product-image]'))}
      role="button"
      tabIndex={0}
      onKeyDown={event => event.key === 'Enter' && onOpenDetail(item, event.currentTarget.querySelector('[data-menu-product-image]'))}
      className="lux-glass group flex h-full cursor-pointer select-none flex-col rounded-[24px] p-1.5 outline-none transition-transform duration-300 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[#E2AB64]/60 sm:rounded-[28px] sm:p-2"
    >
      <LuxDishPhoto item={item} name={name} description={plainMenuText(getItemDesc(item, lang))} eager={eager} discountPct={discountPercent(pricing)}>
        <button
          type="button"
          onClick={copyProductLink}
          title={copyLabel}
          aria-label={copyLabel}
          className="lux-on-photo absolute right-1.5 top-1.5 flex h-11 w-11 items-center justify-center rounded-full transition-opacity sm:right-2 sm:top-2 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
        >
          {copied ? <Check size={16} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
        </button>
      </LuxDishPhoto>
      {scheduleLabel && (
        <p className="lux-gold flex items-center gap-1 px-1.5 pt-2 text-xs font-medium tabular-nums sm:px-2">
          <Clock3 size={12} aria-hidden="true" /> {scheduleLabel}
        </p>
      )}
      <LuxPriceRow item={item} lang={lang} pricing={pricing} formatPrice={formatPrice} />
    </article>
  )
}

/** Staff ordering card in the lux style: same photo and price row, plus add / quantity controls. */
/** Lux product card frame (photo, facts and price) with caller-supplied overlays and footer, for staff catalogue screens.
    Carries its own zk-lux scope so it also renders on workspace pages. */
export function LuxMenuCard({ item, lang, eager = false, formatPrice = formatCurrency, audience = 'waiter', dimmed = false, photoChildren = null, children = null, cardRef, style, className = '' }) {
  const pricing = getMenuOptionPricing(item, getMenuItemOptionGroups(item, lang, { audience }))
  return (
    <div
      ref={cardRef}
      style={style}
      data-menu-product-card
      data-item-id={item.id}
      className={`zk-lux lux-glass group flex h-full flex-col rounded-[24px] p-1.5 sm:rounded-[28px] sm:p-2 ${className}`}
    >
      <LuxDishPhoto item={item} name={getItemName(item, lang)} description={plainMenuText(getItemDesc(item, lang))} eager={eager} discountPct={discountPercent(pricing)} dimmed={dimmed}>
        {photoChildren}
      </LuxDishPhoto>
      <LuxPriceRow item={item} lang={lang} pricing={pricing} formatPrice={formatPrice} />
      {children}
    </div>
  )
}

function LuxOrderCard({ item, qty, onAdd, onIncrement, onDecrement, onOpenDetail, lang, eager, formatPrice, audience, cartAnimationPayload, className = '' }) {
  const inCart = qty > 0
  const unavailable = item?.available === false
  const pricing = getMenuOptionPricing(item, getMenuItemOptionGroups(item, lang, { audience }))
  const name = getItemName(item, lang)
  const labels = {
    add: lang === 'uz' ? "Qo'shish" : lang === 'ru' ? 'Добавить' : 'Add',
    decrease: lang === 'ru' ? 'Уменьшить' : lang === 'uz' ? 'Kamaytirish' : 'Decrease',
    unavailable: lang === 'uz' ? 'Mavjud emas' : lang === 'ru' ? 'Недоступно' : 'Unavailable',
  }

  return (
    <div
      data-menu-product-card
      data-item-id={item.id}
      onClick={event => onOpenDetail(item, event.currentTarget.querySelector('[data-menu-product-image]'))}
      role="button"
      tabIndex={0}
      onKeyDown={event => event.key === 'Enter' && onOpenDetail(item, event.currentTarget.querySelector('[data-menu-product-image]'))}
      className={`lux-glass group flex h-full cursor-pointer select-none flex-col rounded-[24px] p-1.5 outline-none transition-transform duration-300 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-[#E2AB64]/60 sm:rounded-[28px] sm:p-2 ${inCart ? 'ring-2 ring-[#E2AB64]/70' : ''} ${className}`}
    >
      <LuxDishPhoto item={item} name={name} description={plainMenuText(getItemDesc(item, lang))} eager={eager} discountPct={discountPercent(pricing)} dimmed={unavailable}>
        {inCart && (
          <span className="lux-primary pointer-events-none absolute right-2 top-2 flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-[12px] font-semibold sm:right-2.5 sm:top-2.5">
            {formatMenuQuantity(qty, item)}
          </span>
        )}
        {unavailable && (
          <span className="lux-on-photo pointer-events-none absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-semibold">
            {labels.unavailable}
          </span>
        )}
      </LuxDishPhoto>
      <LuxPriceRow item={item} lang={lang} pricing={pricing} formatPrice={formatPrice} />
      <div className="px-1 pb-1 pt-2 sm:px-1.5 sm:pb-1.5" onClick={event => event.stopPropagation()}>
        {inCart ? (
          <div className="lux-soft flex h-[52px] items-center justify-between rounded-full p-[3px]">
            <button
              type="button"
              aria-label={`${labels.decrease}: ${name}`}
              onClick={() => onDecrement(item)}
              className="lux-chip lux-chip-static flex h-11 w-14 items-center justify-center rounded-full transition-transform active:scale-95 sm:w-16"
            >
              <Minus size={18} aria-hidden="true" />
            </button>
            <span className="lux-title min-w-6 text-center text-[17px] font-semibold tabular-nums">{formatMenuQuantity(qty, item)}</span>
            <button
              type="button"
              disabled={unavailable}
              aria-label={`${labels.add}: ${name}`}
              onClick={event => onIncrement(item, cartAnimationPayload(event))}
              className="lux-primary flex h-11 w-14 items-center justify-center rounded-full transition-transform active:scale-95 disabled:opacity-40 sm:w-16"
            >
              <Plus size={18} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={unavailable}
            onClick={event => onAdd(item, cartAnimationPayload(event))}
            className="lux-cta flex h-[52px] w-full items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          >
            {!unavailable && <Plus size={15} />}
            {unavailable ? labels.unavailable : labels.add}
          </button>
        )}
      </div>
    </div>
  )
}

const PUBLIC_DETAIL_PALETTES = {
  dark: {
    page: '#120E0B',
    text: '#F6EEE3',
    title: '#FFF8EE',
    body: '#E4D8C8',
    muted: '#C8B8A4',
    gold: '#D9A866',
    backdropOpacity: 0.45,
    backdropVeil: 'radial-gradient(ellipse at center, rgb(18 14 11 / 35%) 0%, rgb(18 14 11 / 92%) 75%)',
    photoFade: 'linear-gradient(0deg, #120E0B 0%, rgb(18 14 11 / 0%) 100%)',
    card: 'linear-gradient(180deg, rgb(58 44 33 / 70%) 0%, rgb(26 20 15 / 90%) 100%)',
    cardBorder: '1px solid rgb(255 236 210 / 14%)',
    cardShadow: 'inset 0 1px 0 rgb(255 255 255 / 10%), 0 30px 70px rgb(0 0 0 / 50%)',
    panel: 'rgb(255 255 255 / 5%)',
    panelBorder: '1px solid rgb(255 236 210 / 11%)',
    chip: 'rgb(255 255 255 / 6%)',
    chipBorder: '1px solid rgb(255 236 210 / 13%)',
    chipText: '#E9DCCB',
    logoRing: 'none',
    cta: {
      background: 'linear-gradient(180deg, rgb(74 55 40) 0%, rgb(36 27 20) 100%)',
      border: '1px solid rgb(226 171 100 / 75%)',
      boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 12%), 0 0 28px rgb(217 140 60 / 38%)',
      color: '#FFF8EE',
    },
  },
  light: {
    page: '#F6F0E7',
    text: '#2A221B',
    title: '#1F1A15',
    body: '#4A423A',
    muted: '#7A6E62',
    gold: '#8A5A22',
    backdropOpacity: 0.35,
    backdropVeil: 'radial-gradient(ellipse at center, rgb(246 240 231 / 40%) 0%, rgb(246 240 231 / 94%) 75%)',
    photoFade: 'linear-gradient(0deg, #F6F0E7 0%, rgb(246 240 231 / 0%) 100%)',
    card: 'linear-gradient(180deg, rgb(255 253 249 / 80%) 0%, rgb(250 244 235 / 94%) 100%)',
    cardBorder: '1px solid rgb(120 90 60 / 14%)',
    cardShadow: 'inset 0 1px 0 rgb(255 255 255 / 80%), 0 30px 70px rgb(80 55 30 / 18%)',
    panel: 'rgb(255 255 255 / 62%)',
    panelBorder: '1px solid rgb(120 90 60 / 13%)',
    chip: 'rgb(255 255 255 / 70%)',
    chipBorder: '1px solid rgb(120 90 60 / 16%)',
    chipText: '#4A423A',
    logoRing: '0 0 0 1px rgb(120 90 60 / 14%)',
    cta: {
      background: 'linear-gradient(180deg, #FFFDF9 0%, #F2E5D2 100%)',
      border: '1px solid rgb(201 138 62 / 70%)',
      boxShadow: 'inset 0 1px 0 rgb(255 255 255 / 90%), 0 0 26px rgb(217 140 60 / 28%)',
      color: '#3A2A1C',
    },
  },
}

/** Public zarkebab.uz product page: full-height photo under a frosted glass card. Staff keep ProductDetailPage. */
/**
 * Product page for the public menu and, with `order`, for staff ordering (waiter / guest tablet):
 * order = { currentQty, currentNotes, onAddToCart, onCancel } adds required options, quantity, notes and Add to cart.
 */
export function PublicDishDetailPage({ item, category, lang, onBack, formatPrice = formatCurrency, linkBasePath = '/menu', languageControl = null, place = null, reserve = null, audience = 'public', order = null }) {
  const [copied, setCopied] = useState(false)
  const [activeMediaUrl, setActiveMediaUrl] = useState('')
  const [selectedOptions, setSelectedOptions] = useState({})
  const [qty, setQty] = useState(normalizeMenuQuantity(order?.currentQty, item))
  const [notes, setNotes] = useState(order?.currentNotes || '')
  const { theme } = useTheme()

  useEffect(() => {
    setActiveMediaUrl(getMenuItemMediaUrls(item)[0] || '')
    setSelectedOptions({})
    setQty(normalizeMenuQuantity(order?.currentQty, item))
    setNotes(order?.currentNotes || '')
  }, [item?.id, item?.image_url, item?.media_urls, order?.currentQty, order?.currentNotes])

  if (!item) return null

  const name = getItemName(item, lang)
  const desc = getItemDesc(item, lang)
  const mediaUrls = getMenuItemMediaUrls(item)
  const displayedMediaUrl = mediaUrls.includes(activeMediaUrl) ? activeMediaUrl : mediaUrls[0] || ''
  const backdropUrl = isMenuVideoUrl(displayedMediaUrl) ? (mediaUrls.find(url => !isMenuVideoUrl(url)) || '') : displayedMediaUrl
  const allOptionGroups = getMenuItemOptionGroups(item, lang, { audience })
  const optionGroups = allOptionGroups.filter(group => group.options.length > 0)
  const unavailable = Boolean(order) && item?.available === false
  const soldByWeight = isMenuItemSoldByWeight(item)
  const missingRequiredOptions = allOptionGroups.some(group => (
    group.required && !group.options.some(option => option.id === selectedOptions[group.id])
  ))
  const itemPriceMode = normalizePriceMode(item.price_mode || item.priceMode)
  const selectedOptionBasePrice = getSelectedMenuBasePrice(item, allOptionGroups, selectedOptions)
  const orderTotal = calculateUnitPrice(selectedOptionBasePrice, itemPriceMode) * qty
  const pricing = getMenuOptionPricing(item, optionGroups, Object.keys(selectedOptions).length ? selectedOptions : null)
  const priceUnit = menuPriceUnitSuffix(item, lang)
  // A price range is too wide to sit beside the name, so it goes underneath.
  const stackPrice = pricing.maxPrice > pricing.price
  const facts = [
    { icon: Clock3, text: menuPrepTimeLabel(item, lang) },
    { text: gramsLabel(item, lang) },
    { text: millilitresLabel(item, lang) },
    { text: kcalLabel(item, lang) },
    { text: servesLabel(item, lang) },
  ].filter(fact => fact.text)
  const discountPct = pricing.discounted && pricing.oldPrice > 0
    ? Math.round((1 - pricing.price / pricing.oldPrice) * 100)
    : 0
  const labels = {
    back: lang === 'uz' ? 'Yopish' : lang === 'ru' ? 'Закрыть' : 'Close',
    copy: lang === 'uz' ? 'Havolani nusxalash' : lang === 'ru' ? 'Скопировать ссылку' : 'Copy link',
    copied: lang === 'uz' ? 'Nusxalandi' : lang === 'ru' ? 'Скопировано' : 'Copied',
    quantity: soldByWeight ? (lang === 'uz' ? 'Og‘irligi (kg)' : lang === 'ru' ? 'Вес (кг)' : 'Weight (kg)') : (lang === 'uz' ? 'Miqdor' : lang === 'ru' ? 'Количество' : 'Quantity'),
    notes: lang === 'uz' ? 'Maxsus izohlar' : lang === 'ru' ? 'Особые заметки' : 'Special notes',
    notesPlaceholder: lang === 'uz' ? 'Masalan: piyozsiz, yaxshi pishiring...' : lang === 'ru' ? 'Например: без лука, хорошо прожарить...' : 'For example: no onion, well done...',
    cancel: lang === 'uz' ? 'Bekor qilish' : lang === 'ru' ? 'Отмена' : 'Cancel',
    add: lang === 'uz' ? "Savatga qo'shish" : lang === 'ru' ? 'Добавить в корзину' : 'Add to cart',
    chooseOption: lang === 'uz' ? 'Variantni tanlang' : lang === 'ru' ? 'Выберите вариант' : 'Choose an option',
    unavailable: lang === 'uz' ? 'Mavjud emas' : lang === 'ru' ? 'Недоступно' : 'Unavailable',
    decrease: lang === 'uz' ? 'Kamaytirish' : lang === 'ru' ? 'Уменьшить' : 'Decrease',
    increase: lang === 'uz' ? 'Ko‘paytirish' : lang === 'ru' ? 'Увеличить' : 'Increase',
  }

  function addToCart() {
    if (!order || unavailable || missingRequiredOptions) return
    const finalNotes = [optionNoteLine(allOptionGroups, selectedOptions), notes.trim()].filter(Boolean).join('\n')
    order.onAddToCart(item, qty, finalNotes, selectedOptions, selectedOptionBasePrice)
  }

  async function copyProductLink() {
    await copyTextToClipboard(getMenuItemPublicUrl(item, globalThis.location?.origin, linkBasePath))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  // Inline colours keep the dark-theme remap away; each theme has its own palette.
  const ui = PUBLIC_DETAIL_PALETTES[theme === 'dark' ? 'dark' : 'light']
  const glassButton = { background: 'rgb(28 21 16 / 42%)', border: '1px solid rgb(255 240 220 / 22%)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)' }
  const glassCard = {
    background: ui.card,
    border: ui.cardBorder,
    boxShadow: ui.cardShadow,
    backdropFilter: 'blur(26px) saturate(140%)',
    WebkitBackdropFilter: 'blur(26px) saturate(140%)',
  }
  const quietPanel = { background: ui.panel, border: ui.panelBorder }
  const chipIdle = { background: ui.chip, border: ui.chipBorder, color: ui.chipText }
  const chipActive = { background: 'linear-gradient(180deg, #B97A37 0%, #7C4F22 100%)', border: '1px solid #E2AB64', color: '#FFF8EE', boxShadow: '0 6px 18px rgb(201 138 62 / 35%)' }

  return (
    <div className="relative h-full overflow-hidden" style={{ background: ui.page, color: ui.text }}>
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden md:block">
        {backdropUrl && <img src={backdropUrl} alt="" className="h-full w-full scale-110 object-cover blur-2xl" style={{ opacity: ui.backdropOpacity }} />}
        <div className="absolute inset-0" style={{ background: ui.backdropVeil }} />
      </div>

      <div className="absolute inset-x-0 top-0 z-30 flex items-center justify-between gap-2 p-3 sm:p-4 md:px-8 md:py-6">
        <button type="button" onClick={onBack} aria-label={labels.back} title={labels.back} style={glassButton} className="flex h-11 w-11 items-center justify-center rounded-full text-[#FFF8EE] transition-transform active:scale-95">
          <X size={20} />
        </button>
        <div className="flex items-center gap-2">
          {languageControl}
          {!order && <button type="button" onClick={copyProductLink} aria-label={copied ? labels.copied : labels.copy} title={copied ? labels.copied : labels.copy} style={glassButton} className="flex h-11 w-11 items-center justify-center rounded-full text-[#FFF8EE] transition-transform active:scale-95">
            {copied ? <Check size={17} /> : <Copy size={16} />}
          </button>}
        </div>
      </div>

      <div
        className="lux-no-scrollbar relative h-full overflow-y-auto overflow-x-hidden"
        // Tapping the blurred backdrop (anywhere outside the photo and the card) closes the page.
        onClick={event => { if (event.target === event.currentTarget || event.target.hasAttribute('data-dismiss')) onBack() }}
      >

      {/* Desktop: photo and card share one row height, so they are always the same size. */}
      <div data-dismiss className="relative mx-auto min-h-full max-w-[1120px] md:grid md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] md:content-center md:items-stretch md:justify-center md:gap-10 md:px-8 md:py-24 lg:grid-cols-[460px_460px] lg:gap-12">
        <div style={{ viewTransitionName: 'zk-dish' }} className="sticky top-0 h-[64vh] w-full overflow-hidden md:relative md:h-auto md:min-h-[440px] md:rounded-[34px] md:shadow-[0_40px_80px_rgb(0_0_0/55%)]">
          <SafeMenuImage
            src={displayedMediaUrl}
            alt={name}
            className="h-full w-full object-cover object-center"
            containerClassName="h-full w-full"
            fallbackIconSize={64}
            loading="eager"
            fetchPriority="high"
            controls={isMenuVideoUrl(displayedMediaUrl)}
          />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 md:hidden" style={{ background: 'linear-gradient(180deg, rgb(0 0 0 / 45%), transparent)' }} />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-1/2 md:hidden" style={{ background: ui.photoFade }} />
          {discountPct > 0 && (
            <span className="pointer-events-none absolute left-4 top-[4.5rem] z-10 rounded-full px-3 py-1 text-xs font-semibold tracking-wide text-white md:top-4" style={{ background: '#ff5a00' }}>
              −{discountPct}%
            </span>
          )}
        </div>

        <section data-dish-details className="relative z-10 mx-3 -mt-[20vh] mb-4 flex flex-col rounded-[30px] p-5 sm:mx-6 sm:p-7 md:m-0 md:self-stretch" style={{ ...glassCard, viewTransitionName: 'zk-dish-card' }}>
          {mediaUrls.length > 1 && (
            <div className="-mt-1 mb-4 flex gap-2 overflow-x-auto overflow-y-hidden pb-1" role="list" aria-label={name}>
              {mediaUrls.map((url, index) => {
                const active = url === displayedMediaUrl
                return (
                  <button
                    key={url}
                    type="button"
                    role="listitem"
                    onClick={() => setActiveMediaUrl(url)}
                    aria-label={`${name} ${index + 1}`}
                    aria-pressed={active}
                    className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-xl transition-opacity"
                    style={{ border: active ? '1.5px solid #E2AB64' : ui.chipBorder, opacity: active ? 1 : 0.6 }}
                  >
                    <SafeMenuImage src={url} alt="" className="h-full w-full object-cover object-center" fallbackIconSize={18} autoPlay={false} />
                    {isMenuVideoUrl(url) && (
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-white" style={{ background: 'rgb(0 0 0 / 25%)' }}>
                        <Play size={11} fill="currentColor" />
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          )}

          {category && (
            <p className="text-xs font-medium uppercase tracking-[0.3em]" style={{ color: ui.gold }}>{getCategoryName(category, lang)}</p>
          )}
          <div className={`mt-1.5 flex items-start justify-between gap-4 md:flex-col md:gap-2 ${stackPrice ? 'flex-col gap-1' : ''}`}>
            <h1 className="zk-serif min-w-0 text-[32px] font-semibold leading-[1.02] sm:text-[40px] lg:text-[46px]" style={{ color: ui.title }}>{name}</h1>
            <div className={`flex flex-shrink-0 flex-col items-end pt-1.5 md:!flex-row md:!items-baseline md:gap-3 md:!pt-0 ${stackPrice ? '!items-start !pt-0' : ''}`}>
              <p className={`whitespace-nowrap font-semibold ${stackPrice ? 'text-[19px] sm:text-[21px]' : 'text-[21px] sm:text-[24px]'}`} style={{ color: ui.title }}>
                <EditorialPrice amount={pricing.price} formatPrice={formatPrice} />
                {pricing.maxPrice > pricing.price && <> <span className="whitespace-nowrap">– <EditorialPrice amount={pricing.maxPrice} formatPrice={formatPrice} /></span></>}
                {priceUnit && <span className="text-[0.6em] font-normal" style={{ color: ui.muted }}>{priceUnit}</span>}
              </p>
              {pricing.discounted && (
                <EditorialPrice amount={pricing.oldPrice} formatPrice={formatPrice} className="mt-0.5 text-[13px] font-normal line-through opacity-70" />
              )}
            </div>
          </div>

          {facts.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px]" style={{ color: ui.muted }}>
              {facts.map(({ icon: Icon, text }, index) => (
                <React.Fragment key={text}>
                  {index > 0 && <span aria-hidden="true" className="h-1 w-1 rounded-full" style={{ background: ui.gold }} />}
                  <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                    {Icon && <Icon size={13} style={{ color: ui.gold }} />}
                    {text}
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}

          {desc && (
            <p className="mt-4 whitespace-pre-wrap text-[15px] font-light leading-[1.65]" style={{ color: ui.body }}>
              <FormattedMenuText text={desc} fallback="" />
            </p>
          )}

          {optionGroups.map(group => (
            <div key={group.id} className="mt-5 flex items-center gap-2.5 md:flex-wrap">
              <span className="flex-shrink-0 text-[13px] font-medium" style={{ color: ui.muted }}>{group.title}:</span>
              <div className="lux-no-scrollbar -my-1 flex min-w-0 gap-2 overflow-x-auto overflow-y-hidden py-1 md:flex-wrap md:overflow-visible">
                {group.options.map(option => {
                  const active = selectedOptions[group.id] === option.id
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setSelectedOptions(current => ({ ...current, [group.id]: option.id }))}
                      className="h-11 flex-shrink-0 whitespace-nowrap rounded-[14px] px-4 text-[13px] font-medium transition-all"
                      style={active ? chipActive : chipIdle}
                    >
                      {option.label}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}

          <div className="hidden flex-1 md:block" aria-hidden="true" />

          {place && (
            <a
              href={place.href}
              target="_blank"
              rel="noreferrer"
              onClick={place.onClick}
              className="mt-5 flex items-center gap-3 rounded-[20px] p-3 transition-colors"
              style={quietPanel}
            >
              <span className="flex h-12 w-12 flex-shrink-0 items-center justify-center overflow-hidden rounded-full" style={{ background: '#FFF8EE', boxShadow: ui.logoRing }}>
                <img src={place.logo} alt="" className="h-9 w-9 object-contain" />
              </span>
              <span className="min-w-0 flex-1">
                <span className="zk-serif block text-[20px] font-semibold leading-tight" style={{ color: ui.title }}>{place.name}</span>
                <span className="block truncate text-[13px] font-light" style={{ color: ui.muted }}>{place.subtitle}</span>
              </span>
              <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl" style={quietPanel}>
                <ArrowUpRight size={17} style={{ color: ui.title }} />
              </span>
            </a>
          )}

          {reserve && (
            <a
              href={reserve.href}
              className="mt-5 flex h-14 w-full items-center justify-center gap-2 rounded-full text-[16px] font-medium tracking-wide transition-transform active:scale-[0.99]"
              style={ui.cta}
            >
              <Phone size={17} /> {reserve.label}
            </a>
          )}

          {order && (
            <div className="mt-5 space-y-3">
              <div className="flex items-center justify-between gap-3 rounded-[20px] p-3" style={quietPanel}>
                <span className="text-[14px] font-medium" style={{ color: ui.title }}>{labels.quantity}</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={`${labels.decrease}: ${name}`}
                    onClick={() => setQty(current => Math.max(menuQuantityStep(item), changeMenuQuantity(current, item, -1)))}
                    className="flex h-11 w-11 items-center justify-center rounded-full"
                    style={chipIdle}
                  >
                    <Minus size={16} aria-hidden="true" />
                  </button>
                  {soldByWeight ? (
                    <input
                      type="number"
                      min={menuQuantityStep(item)}
                      step={menuQuantityStep(item)}
                      value={qty}
                      disabled={unavailable}
                      onChange={event => setQty(normalizeMenuQuantity(event.target.value, item))}
                      aria-label={labels.quantity}
                      className="w-16 bg-transparent text-center text-[20px] font-semibold tabular-nums outline-none"
                      style={{ color: ui.title }}
                    />
                  ) : (
                    <span className="min-w-8 text-center text-[20px] font-semibold tabular-nums" style={{ color: ui.title }}>{qty}</span>
                  )}
                  <button
                    type="button"
                    aria-label={`${labels.increase}: ${name}`}
                    disabled={unavailable}
                    onClick={() => setQty(current => changeMenuQuantity(current, item, 1))}
                    className="flex h-11 w-11 items-center justify-center rounded-full disabled:opacity-40"
                    style={chipActive}
                  >
                    <Plus size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
              <textarea
                value={notes}
                onChange={event => setNotes(event.target.value)}
                placeholder={labels.notesPlaceholder}
                aria-label={labels.notes}
                rows={2}
                className="w-full resize-none rounded-[20px] px-4 py-3 text-[14px] leading-6 outline-none"
                style={{ ...quietPanel, color: ui.title }}
              />
              <div className="flex gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={order.onCancel || onBack}
                  className="h-13 min-h-[52px] flex-1 rounded-full text-[14px] font-medium"
                  style={chipIdle}
                >
                  {labels.cancel}
                </button>
                <button
                  type="button"
                  onClick={addToCart}
                  disabled={unavailable || missingRequiredOptions}
                  className="lux-primary min-h-[52px] flex-[2] rounded-full px-4 text-[14px] font-semibold disabled:cursor-not-allowed disabled:opacity-50 sm:text-[15px]"
                >
                  {unavailable ? labels.unavailable : missingRequiredOptions ? labels.chooseOption : `${labels.add} · ${formatPrice(orderTotal)}`}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
      </div>
    </div>
  )
}

export function ProductDetailPage(props) {
  // Staff ordering in the lux style reuses the public product page with ordering controls.
  if (props.variant === 'lux' && !props.readOnly) {
    const { item, category, currentQty, currentNotes, lang, onBack, onCancel, onAddToCart, formatPrice, languageControl, audience = 'waiter' } = props
    return (
      <div className="zk-lux h-full">
        <PublicDishDetailPage
          item={item}
          category={category}
          lang={lang}
          onBack={onBack}
          formatPrice={formatPrice}
          languageControl={languageControl}
          audience={audience}
          order={{ currentQty, currentNotes, onAddToCart, onCancel }}
        />
      </div>
    )
  }
  return <ClassicProductDetailPage {...props} />
}

function ClassicProductDetailPage({ item, category, currentQty, currentNotes, lang, onBack, onCancel, onAddToCart, readOnly = false, formatPrice = formatCurrency, linkBasePath = '/menu', languageControl = null, audience = 'public' }) {
  const [qty, setQty] = useState(normalizeMenuQuantity(currentQty, item))
  const [notes, setNotes] = useState(currentNotes || '')
  const [selectedOptions, setSelectedOptions] = useState({})
  const [copied, setCopied] = useState(false)
  const [activeMediaUrl, setActiveMediaUrl] = useState('')

  useEffect(() => {
    setQty(normalizeMenuQuantity(currentQty, item))
    setNotes(currentNotes || '')
    setSelectedOptions({})
    setActiveMediaUrl(getMenuItemMediaUrls(item)[0] || '')
  }, [item?.id, item?.image_url, item?.media_urls, currentQty, currentNotes])

  if (!item) return null

  const name = getItemName(item, lang)
  const desc = getItemDesc(item, lang)
  const kcal = kcalLabel(item, lang)
  const serves = servesLabel(item, lang)
  const grams = gramsLabel(item, lang)
  const millilitres = millilitresLabel(item, lang)
  const soldByWeight = isMenuItemSoldByWeight(item)
  const priceUnit = menuPriceUnitSuffix(item, lang)
  const prepTime = menuPrepTimeLabel(item, lang)
  const mediaUrls = getMenuItemMediaUrls(item)
  const unavailable = !readOnly && item?.available === false
  const displayedMediaUrl = mediaUrls.includes(activeMediaUrl) ? activeMediaUrl : mediaUrls[0] || ''
  const optionGroups = getMenuItemOptionGroups(item, lang, { audience })
  const missingRequiredOptions = optionGroups.some(group => (
    group.required && !group.options.some(option => option.id === selectedOptions[group.id])
  ))
  const itemPriceMode = normalizePriceMode(item.price_mode || item.priceMode)
  const selectedOptionBasePrice = getSelectedMenuBasePrice(item, optionGroups, selectedOptions)
  const pricing = getMenuOptionPricing(item, optionGroups, Object.keys(selectedOptions).length ? selectedOptions : null)
  const selectedOptionFullPrice = calculateUnitPrice(selectedOptionBasePrice, itemPriceMode)
  const optionNotes = optionNoteLine(optionGroups, selectedOptions)
  const finalNotes = [optionNotes, notes.trim()].filter(Boolean).join('\n')
  const labels = {
    back: lang === 'uz' ? 'Menyuga qaytish' : lang === 'ru' ? 'Назад в меню' : 'Back to menu',
    description: lang === 'uz' ? 'Tavsif' : lang === 'ru' ? 'Описание' : 'Description',
    noDescription: lang === 'uz' ? 'Tavsif qo‘shilmagan.' : lang === 'ru' ? 'Описание не добавлено.' : 'No description added.',
    quantity: soldByWeight ? (lang === 'uz' ? 'Og‘irligi (kg)' : lang === 'ru' ? 'Вес (кг)' : 'Weight (kg)') : (lang === 'uz' ? 'Miqdor' : lang === 'ru' ? 'Количество' : 'Quantity'),
    quantitySub: soldByWeight
      ? (lang === 'uz' ? 'Kerakli vaznni kiriting' : lang === 'ru' ? 'Укажите нужный вес' : 'Enter the required weight')
      : (lang === 'uz' ? 'Porsiyalar sonini tanlang' : lang === 'ru' ? 'Выберите количество порций' : 'Choose how many portions'),
    notes: lang === 'uz' ? 'Maxsus izohlar' : lang === 'ru' ? 'Особые заметки' : 'Special notes',
    notesSub: lang === 'uz' ? 'Buyurtma uchun ixtiyoriy ko‘rsatma' : lang === 'ru' ? 'Дополнительная инструкция к заказу' : 'Optional order instruction',
    notesPlaceholder: lang === 'uz' ? 'Masalan: piyozsiz, yaxshi pishiring...' : lang === 'ru' ? 'Например: без лука, хорошо прожарить...' : 'For example: no onion, well done...',
    cancel: lang === 'uz' ? 'Bekor qilish' : lang === 'ru' ? 'Отмена' : 'Cancel',
    add: lang === 'uz' ? "Savatga qo'shish" : lang === 'ru' ? 'Добавить в корзину' : 'Add to Cart',
    copy: lang === 'uz' ? 'Havolani nusxalash' : lang === 'ru' ? 'Скопировать ссылку' : 'Copy link',
    copied: lang === 'uz' ? 'Nusxalandi' : lang === 'ru' ? 'Скопировано' : 'Copied',
    unavailable: lang === 'uz' ? 'Mavjud emas' : lang === 'ru' ? 'Недоступно' : 'Unavailable',
    unavailableSub: lang === 'uz'
      ? 'Bu taomni hozir buyurtmaga qo‘shib bo‘lmaydi.'
      : lang === 'ru'
        ? 'Это блюдо сейчас нельзя добавить в заказ.'
        : 'This meal cannot be added to an order right now.',
  }
  const optionSectionTitle = lang === 'uz' ? 'Variantlar' : lang === 'ru' ? 'Варианты' : 'Options'
  const noAvailableOptions = lang === 'uz'
    ? 'Hozircha mavjud variant yo‘q.'
    : lang === 'ru'
      ? 'Сейчас нет доступных вариантов.'
      : 'No variants are currently available.'
  const shouldShowOptionSectionTitle = optionGroups.length !== 1 ||
    String(optionGroups[0]?.title || '').trim().toLocaleLowerCase() !== optionSectionTitle.toLocaleLowerCase()

  const total = selectedOptionFullPrice * qty

  async function copyProductLink() {
    await copyTextToClipboard(getMenuItemPublicUrl(item, globalThis.location?.origin, linkBasePath))
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1400)
  }

  return (
    <div className={`flex h-full flex-col ${readOnly ? 'bg-white' : 'bg-[#FAF6EE]'}`}>
      <div className="sticky top-0 z-20 flex items-center gap-3 border-b border-[#E5E7EB] bg-white px-5 py-3 shadow-sm">
        <button
          onClick={onBack}
          className="w-11 h-11 rounded-2xl border border-[#E5E7EB] bg-white text-[#64748B] flex items-center justify-center hover:bg-[#F8FAFC] hover:text-[#0F3B2E] active:scale-95 transition-all shadow-sm"
          aria-label={labels.back}
        >
          <ArrowLeft size={20} />
        </button>
        <div className="min-w-0 flex-1">
          <h1 className={`truncate text-xl font-black uppercase tracking-tight ${unavailable ? 'text-[#6B7280]' : 'text-[#111827]'}`}>{name}</h1>
          {category && (
            <p className="mt-0.5 text-xs font-black uppercase tracking-wider text-[#FF4D00]">
              {getCategoryName(category, lang)}
            </p>
          )}
        </div>
        <div className="flex flex-col items-end gap-1">
          {(languageControl || readOnly) && (
            <div className="mb-1 flex items-center justify-end gap-2">
              {languageControl}
              {readOnly && (
                <button
                  type="button"
                  onClick={copyProductLink}
                  className="inline-flex h-9 items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white px-3 text-[12px] font-black text-[#1F2937] shadow-sm transition-colors hover:border-orange-200 hover:bg-[#fff4ed] hover:text-[#ff5a00]"
                >
                  {copied ? <Check size={14} /> : <Copy size={14} />}
                  <span className="hidden sm:inline">{copied ? labels.copied : labels.copy}</span>
                </button>
              )}
            </div>
          )}
          {pricing.discounted && (
            <p className="whitespace-nowrap text-sm font-bold text-[#9CA3AF] line-through tabular-nums">
              {formatPrice(pricing.oldPrice)}
            </p>
          )}
          <p className={`text-xl sm:text-2xl font-black tabular-nums ${unavailable ? 'text-[#6B7280]' : pricing.discounted ? 'text-red-600' : 'text-[#FF4D00]'}`}>
            {formatPrice(pricing.price)}{pricing.maxPrice > pricing.price ? ` – ${formatPrice(pricing.maxPrice)}` : ''}{priceUnit}
          </p>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2.5 py-1 text-[11px] font-black text-amber-700 ring-1 ring-amber-200">
            <Clock3 size={12} /> {prepTime}
          </span>
          {(grams || millilitres || kcal || serves) && (
            <div className="flex flex-wrap justify-end gap-1">
              {grams && (
                <span className="rounded-full bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-black text-[#64748B] ring-1 ring-[#E5E7EB]">
                  {grams}
                </span>
              )}
              {millilitres && (
                <span className="rounded-full bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-black text-[#64748B] ring-1 ring-[#E5E7EB]">
                  {millilitres}
                </span>
              )}
              {kcal && (
                <span className="rounded-full bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-black text-[#64748B] ring-1 ring-[#E5E7EB]">
                  {kcal}
                </span>
              )}
              {serves && (
                <span className="rounded-full bg-[#F8FAFC] px-2.5 py-1 text-[11px] font-black text-[#64748B] ring-1 ring-[#E5E7EB]">
                  {serves}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className={`flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 ${readOnly ? 'pb-6' : 'pb-28'}`}>
        <div className="mx-auto w-full max-w-[1120px]">
          <section className="grid gap-5 rounded-[28px] border border-[#E5E7EB] bg-white p-4 shadow-sm md:grid-cols-[minmax(320px,0.9fr)_minmax(360px,1.1fr)] md:p-5 lg:gap-6">
            <div className="min-w-0">
              <div className="relative aspect-square w-full overflow-hidden rounded-[22px] bg-orange-50 md:max-h-[520px]">
                <SafeMenuImage
                  src={displayedMediaUrl}
                  alt={name}
                  className={`h-full w-full object-cover object-center ${unavailable ? 'grayscale opacity-55' : ''}`}
                  fallbackIconSize={64}
                  controls={isMenuVideoUrl(displayedMediaUrl)}
                />
              </div>
              {mediaUrls.length > 1 && (
                <div className="mt-3 flex gap-2 overflow-x-auto overflow-y-hidden pb-1" role="list" aria-label={name}>
                  {mediaUrls.map((url, index) => {
                    const active = url === displayedMediaUrl
                    return (
                      <button
                        key={url}
                        type="button"
                        role="listitem"
                        onClick={() => setActiveMediaUrl(url)}
                        aria-label={`${name} ${index + 1}`}
                        aria-pressed={active}
                        className={`relative h-20 w-20 flex-shrink-0 overflow-hidden rounded-xl border-2 bg-orange-50 transition-colors ${
                          active ? 'border-[#ff5a00] ring-2 ring-orange-100' : 'border-[#E5E7EB] hover:border-orange-200'
                        }`}
                      >
                        <SafeMenuImage
                          src={url}
                          alt=""
                          className="h-full w-full object-cover object-center"
                          fallbackIconSize={22}
                          autoPlay={false}
                        />
                        {isMenuVideoUrl(url) && (
                          <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/15">
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white">
                              <Play size={12} fill="currentColor" />
                            </span>
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
            <div className="min-w-0 space-y-5">
              <div>
                {category && (
                  <span className="mb-3 inline-flex rounded-full bg-[#FFF4ED] px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#FF4D00]">
                    {getCategoryName(category, lang)}
                  </span>
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className={`text-2xl font-black uppercase tracking-tight sm:text-3xl ${unavailable ? 'text-[#6B7280]' : 'text-[#111827]'}`}>{name}</h2>
                  {unavailable && (
                    <span className="inline-flex rounded-full bg-[#E5E7EB] px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#4B5563] ring-1 ring-[#D1D5DB]">
                      {labels.unavailable}
                    </span>
                  )}
                </div>
                {unavailable && <p className="mt-2 text-sm font-semibold text-[#6B7280]">{labels.unavailableSub}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {pricing.discounted && (
                    <p className="text-sm font-bold text-[#9CA3AF] line-through">{formatPrice(pricing.oldPrice)}</p>
                  )}
                  <p className={`${unavailable ? 'text-lg text-[#6B7280]' : pricing.discounted ? 'text-xl text-red-600' : 'text-lg text-[#FF4D00]'} font-black`}>
                    {formatPrice(pricing.price)}{pricing.maxPrice > pricing.price ? ` – ${formatPrice(pricing.maxPrice)}` : ''}{priceUnit}
                  </p>
                  {grams && (
                    <span className="rounded-full bg-[#FFF4ED] px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#FF4D00] ring-1 ring-[#FFD8BF]">
                      {grams}
                    </span>
                  )}
                  {millilitres && (
                    <span className="rounded-full bg-[#FFF4ED] px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#FF4D00] ring-1 ring-[#FFD8BF]">
                      {millilitres}
                    </span>
                  )}
                  {kcal && (
                    <span className="rounded-full bg-[#FFF4ED] px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#FF4D00] ring-1 ring-[#FFD8BF]">
                      {kcal}
                    </span>
                  )}
                  {serves && (
                    <span className="rounded-full bg-[#FFF4ED] px-3 py-1.5 text-xs font-black uppercase tracking-wide text-[#FF4D00] ring-1 ring-[#FFD8BF]">
                      {serves}
                    </span>
                  )}
                </div>
              </div>

              <div className="border-t border-[#EEF2F6] pt-4">
                <p className="mb-2 text-[11px] font-black uppercase tracking-[0.22em] text-[#8EA0BB]">{labels.description}</p>
                <p className="whitespace-pre-wrap text-[14px] leading-6 text-[#475569]">
                  <FormattedMenuText text={desc} fallback={labels.noDescription} />
                </p>
              </div>

              {optionGroups.length > 0 && (
              <div className="rounded-[22px] border border-[#E5E7EB] bg-[#FBFCFE] p-4">
                {shouldShowOptionSectionTitle && (
                <div className="mb-3">
                  <h3 className="text-base font-black text-[#111827]">
                    {optionSectionTitle}
                  </h3>
                </div>
                )}
                <div className="space-y-4">
                  {optionGroups.map(group => (
                    <div key={group.id}>
                      <p className="mb-2 text-sm font-black text-[#111827]">
                        {group.title}{group.required && <span className="text-[#ff5a00]">*</span>}
                      </p>
                      <div className="space-y-2">
                        {group.options.length === 0 && (
                          <p className="rounded-2xl border border-dashed border-gray-200 bg-white px-3 py-3 text-sm font-semibold text-gray-400">
                            {noAvailableOptions}
                          </p>
                        )}
                        {group.options.map(option => (
                          <label
                            key={option.id}
                            className={`flex items-center justify-between gap-3 rounded-2xl border px-3 py-2.5 text-sm font-semibold transition-colors ${readOnly ? 'cursor-default' : 'cursor-pointer'} ${
                              selectedOptions[group.id] === option.id
                                ? 'border-[#ff5a00] bg-[#fff4ed] text-[#111827]'
                                : 'border-[#E5E7EB] bg-white text-[#475569]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <input
                                type="radio"
                                name={`option-${item.id}-${group.id}`}
                                checked={selectedOptions[group.id] === option.id}
                                disabled={readOnly}
                                onChange={() => {
                                  if (!readOnly) setSelectedOptions(current => ({ ...current, [group.id]: option.id }))
                                }}
                                className="h-4 w-4 accent-[#ff5a00]"
                              />
                              <span className="truncate">{option.label}</span>
                            </span>
                            <span className="flex flex-shrink-0 items-center gap-2 text-xs font-black text-[#64748B]">
                              {option.stock_count > 0 && (
                                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700 ring-1 ring-emerald-100">
                                  {option.stock_count}
                                </span>
                              )}
                              {option.price > 0 ? formatPrice(calculateUnitPrice(option.price, itemPriceMode)) : option.price_delta > 0 ? `+${formatPrice(option.price_delta)}` : null}
                            </span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              )}

              {!readOnly && (
              <div className="rounded-[22px] border border-[#E5E7EB] bg-[#FBFCFE] p-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h3 className="text-base font-black text-[#111827]">{labels.quantity}</h3>
                    <p className="mt-1 text-sm text-[#8A94A6]">{labels.quantitySub}</p>
                  </div>
                  <div className="flex w-full items-center justify-between gap-4 rounded-[18px] border border-[#E5E7EB] bg-white p-1.5 sm:w-auto">
                    <button
                      onClick={() => setQty(q => Math.max(menuQuantityStep(item), changeMenuQuantity(q, item, -1)))}
                      className="w-12 h-12 rounded-2xl bg-white border border-[#E5E7EB] flex items-center justify-center text-[#64748B] hover:text-[#0F3B2E] active:scale-95 transition-all shadow-sm"
                    >
                      <Minus size={18} />
                    </button>
                    {soldByWeight ? (
                      <label className="flex min-w-[112px] items-center justify-center gap-1">
                        <input
                          type="number"
                          min={menuQuantityStep(item)}
                          step={menuQuantityStep(item)}
                          value={qty}
                          disabled={unavailable}
                          onChange={event => setQty(normalizeMenuQuantity(event.target.value, item))}
                          className="w-20 bg-transparent text-center text-2xl font-black leading-none text-[#111827] tabular-nums outline-none disabled:cursor-not-allowed disabled:text-[#9CA3AF]"
                          aria-label={labels.quantity}
                        />
                        <span className="text-sm font-black text-[#64748B]">kg</span>
                      </label>
                    ) : (
                      <span className="min-w-[44px] text-center text-2xl font-black leading-none text-[#111827] tabular-nums">{qty}</span>
                    )}
                    <button
                      onClick={() => setQty(q => changeMenuQuantity(q, item, 1))}
                      disabled={unavailable}
                      className="w-12 h-12 rounded-2xl bg-[#0F3B2E] flex items-center justify-center text-white hover:bg-[#0A2A20] active:scale-95 transition-all shadow-sm disabled:cursor-not-allowed disabled:bg-[#9CA3AF] disabled:shadow-none"
                    >
                      <Plus size={20} />
                    </button>
                  </div>
                </div>
              </div>
              )}

              {!readOnly && (
              <div className="rounded-[22px] border border-[#E5E7EB] bg-[#FBFCFE] p-4">
                <div className="mb-3">
                  <h3 className="text-base font-black text-[#111827]">{labels.notes}</h3>
                  <p className="mt-1 text-sm text-[#8A94A6]">{labels.notesSub}</p>
                </div>
                <textarea
                  value={notes}
                  onChange={e => setNotes(e.target.value)}
                  placeholder={labels.notesPlaceholder}
                  rows={3}
                  className="w-full resize-none rounded-[18px] border border-[#E5E7EB] bg-white px-4 py-3 text-[14px] leading-6 text-[#1F2937] placeholder-[#9CA3AF] transition-all focus:border-[#ff5a00] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#ff5a00]/15"
                />
              </div>
              )}
            </div>
          </section>
        </div>
      </div>

      {!readOnly && (
      <div className="sticky bottom-0 z-20 border-t border-[#E5E7EB] bg-white/95 px-4 py-3 shadow-[0_-10px_30px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="mx-auto flex w-full max-w-[1120px] gap-3">
          <button
            onClick={onCancel}
            className="h-14 flex-1 rounded-2xl border border-[#E5E7EB] bg-white text-sm font-black text-[#64748B] hover:bg-[#F8FAFC] active:scale-[0.99] transition-all"
          >
              {t(lang, 'cancel')}
          </button>
          <button
            onClick={() => { if (!unavailable && !missingRequiredOptions) onAddToCart(item, qty, finalNotes, selectedOptions, selectedOptionBasePrice) }}
            disabled={unavailable || missingRequiredOptions}
            className="h-14 flex-[2] rounded-2xl bg-[#0F3B2E] text-sm sm:text-base font-black text-white hover:bg-[#0A2A20] active:scale-[0.99] transition-all shadow-[0_8px_18px_rgba(15,59,46,0.22)] disabled:cursor-not-allowed disabled:bg-[#9CA3AF] disabled:shadow-none"
          >
            {unavailable ? labels.unavailable : `${labels.add} - ${formatPrice(total)}`}
          </button>
        </div>
      </div>
      )}
    </div>
  )
}
