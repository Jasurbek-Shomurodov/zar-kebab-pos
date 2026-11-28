// Menu image and video upload to R2, and the admin media fields built on it.
import { useState, useRef } from 'react'
import { t } from '../../lib/i18n'
import { Plus, Trash2, UtensilsCrossed, ImagePlus, Loader2 } from 'lucide-react'
import MenuMedia from '../MenuMedia'
import { supabase } from '../../lib/supabase'
import {
  hasMenuItemImage,
  isMenuVideoUrl,
  MENU_IMAGE_ACCEPT,
  MENU_IMAGE_MIME_TYPES,
  MENU_PRODUCT_MEDIA_ACCEPT,
  MENU_VIDEO_MIME_TYPES,
  normalizeMenuMediaUrls,
} from '../../lib/menuMedia'

const MENU_IMAGE_TYPES = new Set(MENU_IMAGE_MIME_TYPES)

const MENU_PRODUCT_MEDIA_TYPES = new Set([...MENU_IMAGE_MIME_TYPES, ...MENU_VIDEO_MIME_TYPES])

const MAX_MENU_MEDIA_BYTES = 4 * 1024 * 1024

function validateMenuImage(file, allowVideo = false) {
  const allowedTypes = allowVideo ? MENU_PRODUCT_MEDIA_TYPES : MENU_IMAGE_TYPES
  if (!allowedTypes.has(String(file?.type || '').toLowerCase())) {
    throw new Error(allowVideo
      ? 'Only JPEG, PNG, WebP, GIF, AVIF, MP4, or WebM menu media is allowed'
      : 'Only JPEG, PNG, WebP, GIF, or AVIF images are allowed')
  }
  if (Number(file?.size || 0) > MAX_MENU_MEDIA_BYTES) throw new Error('File must be 4 MB or smaller')
  return file
}

async function getAuthToken() {
  const { data: { session } } = await supabase.auth.getSession()
  return session?.access_token || ''
}

async function uploadMenuImageToR2({ file, type, entityId }) {
  const token = await getAuthToken()
  const body = new FormData()
  body.append('file', file)
  body.append('type', type)
  if (entityId) body.append('entityId', entityId)

  const response = await fetch('/api/menu-image/upload', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body,
  })
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(data.error || 'Could not upload image')
  return data
}

function formatMenuImageUploadError(lang, message) {
  const text = String(message || '')
  return text
}

export async function deleteMenuImageFromR2(imageUrl) {
  if (!imageUrl) return
  const token = await getAuthToken()
  await fetch('/api/menu-image/delete', {
    method: 'DELETE',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ url: imageUrl }),
  })
}

export function SafeMenuImage({ src, alt = '', className = '', fallbackClassName = '', iconSize = 28 }) {
  return (
    <MenuMedia
      src={src}
      alt={alt}
      className={className}
      containerClassName={fallbackClassName || 'h-full w-full'}
      fallback={
        <div className={`bg-orange-50 flex items-center justify-center ${fallbackClassName}`}>
          <UtensilsCrossed size={iconSize} className="text-orange-200" />
        </div>
      }
    />
  )
}

export function ImageUploadField({ label, value, onChange, onUploadComplete, lang, type, entityId, allowVideo = false }) {
  const fileRef = useRef(null)
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')

  async function handleFile(e) {
    const file = e.target.files?.[0]
    if (!file) return
    const input = e.target
    setUploading(true)
    setError('')
    try {
      const previousUrl = value
      const data = await uploadMenuImageToR2({ file: validateMenuImage(file, allowVideo), type, entityId })
      onChange({ target: { value: data.url } })
      await onUploadComplete?.({ newUrl: data.url, previousUrl })
    } catch (err) {
      setError(`${t(lang, 'uploadError')}: ${formatMenuImageUploadError(lang, err.message)}`)
    } finally {
      setUploading(false)
      input.value = ''
    }
  }

  return (
    <div>
      <label className="ws-caption mb-1.5 block font-medium">{label}</label>
      <div className="flex gap-2 items-center">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="ws-btn ws-btn-outline ws-btn-sm !h-11 border-dashed !border-[#dcd9d6]"
        >
          {uploading ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
          {uploading ? t(lang, 'uploading') : t(lang, 'upload')}
        </button>
        <input
          type="text"
          value={value}
          onChange={onChange}
          placeholder="https://..."
          className="ws-input flex-1"
        />
        <input
          ref={fileRef}
          type="file"
          accept={allowVideo ? MENU_PRODUCT_MEDIA_ACCEPT : MENU_IMAGE_ACCEPT}
          className="hidden"
          onChange={handleFile}
        />
      </div>
      {value && (
        <MenuMedia
          src={value}
          alt={t(lang, allowVideo ? 'mediaPreview' : 'imagePreview')}
          controls={allowVideo}
          autoPlay={false}
          className={`mt-2 rounded-[10px] border border-[#e4e1de] bg-[#f6f5f3] object-cover object-center ${allowVideo ? 'h-24 w-36' : 'h-20 w-20'}`}
        />
      )}
      {allowVideo && <p className="ws-caption mt-1.5">{t(lang, 'mediaHelp')}</p>}
      {error && <p role="alert" className="ws-notice ws-tone-negative mt-2 !py-2 !text-[13px]">{error}</p>}
    </div>
  )
}

export function MediaGalleryField({ label, values, onChange, onUploadComplete, lang, entityId, required = false }) {
  const fileRef = useRef(null)
  const [urlDraft, setUrlDraft] = useState('')
  const [uploading, setUploading] = useState(false)
  const [error, setError] = useState('')
  const mediaUrls = normalizeMenuMediaUrls(values)

  async function handleFiles(event) {
    const input = event.target
    const files = [...(input.files || [])]
    if (files.length === 0) return

    setUploading(true)
    setError('')
    const nextUrls = [...mediaUrls]
    const failed = []
    for (const file of files) {
      try {
        const data = await uploadMenuImageToR2({
          file: validateMenuImage(file, true),
          type: 'product',
          entityId,
        })
        nextUrls.push(data.url)
        await onUploadComplete?.({ newUrl: data.url, previousUrl: '' })
      } catch (uploadError) {
        failed.push(uploadError.message)
      }
    }
    onChange(normalizeMenuMediaUrls(nextUrls))
    if (failed.length > 0) {
      setError(`${t(lang, 'uploadError')}: ${formatMenuImageUploadError(lang, failed[0])}`)
    }
    setUploading(false)
    input.value = ''
  }

  function addUrl() {
    const value = urlDraft.trim()
    if (!/^https?:\/\//i.test(value)) {
      setError(t(lang, 'invalidMediaUrl'))
      return
    }
    onChange(normalizeMenuMediaUrls([...mediaUrls, value]))
    setUrlDraft('')
    setError('')
  }

  function removeUrl(url) {
    onChange(mediaUrls.filter(value => value !== url))
    setError('')
  }

  function makeCover(url) {
    onChange([url, ...mediaUrls.filter(value => value !== url)])
  }

  const missingRequiredImage = required && !hasMenuItemImage(mediaUrls)

  return (
    <div>
      <label className={`ws-caption mb-1.5 block font-medium ${missingRequiredImage ? '!text-[#c4262c]' : ''}`}>{label}{required ? ' *' : ''}</label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="ws-btn ws-btn-outline ws-btn-sm !h-11 border-dashed !border-[#dcd9d6]"
        >
          {uploading ? <Loader2 size={15} className="animate-spin" /> : <ImagePlus size={15} />}
          {uploading ? t(lang, 'uploading') : t(lang, 'upload')}
        </button>
        <input
          ref={fileRef}
          type="file"
          accept={MENU_PRODUCT_MEDIA_ACCEPT}
          multiple
          className="hidden"
          onChange={handleFiles}
        />
        <div className="flex min-w-0 flex-1 gap-2">
          <input
            type="url"
            value={urlDraft}
            onChange={event => setUrlDraft(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault()
                addUrl()
              }
            }}
            placeholder="https://..."
            className="ws-input flex-1"
          />
          <button
            type="button"
            onClick={addUrl}
            disabled={!urlDraft.trim()}
            className="ws-btn ws-btn-outline ws-btn-sm !h-11"
          >
            <Plus size={14} />
            {t(lang, 'addMediaUrl')}
          </button>
        </div>
      </div>

      {mediaUrls.length > 0 ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {mediaUrls.map((url, index) => (
            <div key={url} className={`overflow-hidden rounded-[10px] border bg-white ${index === 0 ? 'border-[#ff5a00]' : 'border-[#e4e1de]'}`}>
              <div className="relative aspect-square overflow-hidden bg-[#f6f5f3]">
                <MenuMedia
                  src={url}
                  alt={`${t(lang, 'mediaPreview')} ${index + 1}`}
                  controls={isMenuVideoUrl(url)}
                  autoPlay={false}
                  className="h-full w-full object-cover object-center"
                  containerClassName="h-full w-full"
                  fallback={
                    <div className="flex h-full w-full items-center justify-center bg-[#f6f5f3]">
                      <UtensilsCrossed size={22} className="text-[#a8a49e]" />
                    </div>
                  }
                />
                {index === 0 && (
                  <span className="ws-badge absolute left-2 top-2 !border-transparent !bg-[#cc4800] !text-white">
                    {t(lang, 'mediaCover')}
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeUrl(url)}
                  title={t(lang, 'deleteMedia')}
                  aria-label={`${t(lang, 'deleteMedia')} ${index + 1}`}
                  className="ws-btn ws-btn-outline ws-btn-danger ws-btn-sm ws-btn-icon absolute right-2 top-2"
                >
                  <Trash2 size={14} />
                </button>
              </div>
              {index > 0 && (
                <button
                  type="button"
                  onClick={() => makeCover(url)}
                  className="flex h-11 w-full items-center justify-center gap-1 border-t border-[#e4e1de] text-[13px] font-medium text-[#68655f] transition-colors hover:bg-[#ebe8e5] hover:text-[#22201d]"
                >
                  {t(lang, 'makeMediaCover')}
                </button>
              )}
            </div>
          ))}
        </div>
      ) : (
        <div className="ws-caption mt-3 rounded-[10px] border border-dashed border-[#dcd9d6] bg-[#f6f5f3] px-3 py-5 text-center">
          {t(lang, 'mediaEmpty')}
        </div>
      )}
      <p className="ws-caption mt-1.5">{t(lang, 'mediaHelp')}</p>
      {required && (
        <p className={`ws-caption mt-1.5 font-medium ${missingRequiredImage ? '!text-[#c4262c]' : ''}`}>
          * {lang === 'uz'
            ? 'Yangi mahsulot uchun kamida bitta rasm majburiy.'
            : lang === 'ru'
              ? 'Для нового товара нужно хотя бы одно фото.'
              : 'At least one photo is required for every new product.'}
        </p>
      )}
      {error && <p role="alert" className="ws-notice ws-tone-negative mt-2 !py-2 !text-[13px]">{error}</p>}
    </div>
  )
}
