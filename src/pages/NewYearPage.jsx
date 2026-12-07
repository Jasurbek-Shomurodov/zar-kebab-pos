import React from 'react'
import FestivePage from './FestivePage'
import { NEW_YEAR_EVENT } from '../lib/newYearContent'

// /new-year: the New Year dasturxon. Other holidays render the same FestivePage with their own event.
export default function NewYearPage() {
  return <FestivePage event={NEW_YEAR_EVENT} />
}
