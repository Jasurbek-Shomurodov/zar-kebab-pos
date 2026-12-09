import React, { useEffect, useState } from 'react'
import { Shimmer } from './PageShimmer'

// QR code for a one-time Telegram connect link (t.me/<bot>?start=employee_<token>).
// Rendered in the browser so the token never reaches a hosted QR service.
export default function TelegramLinkQr({ url, alt }) {
  const [qr, setQr] = useState({ url: '', dataUrl: '' })

  useEffect(() => {
    if (!url) return undefined
    let cancelled = false
    import('qrcode')
      .then(QRCode => QRCode.default.toDataURL(url, { width: 280, margin: 1, errorCorrectionLevel: 'M' }))
      .then(dataUrl => { if (!cancelled) setQr({ url, dataUrl }) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [url])

  if (!url) return null
  return (
    <div className="mx-auto shrink-0 rounded-2xl bg-white p-2 ring-1 ring-black/5" data-testid="telegram-link-qr">
      {qr.url === url && qr.dataUrl
        ? <img src={qr.dataUrl} alt={alt} className="block size-[140px]" />
        : <Shimmer className="size-[140px] rounded-xl" />}
    </div>
  )
}
