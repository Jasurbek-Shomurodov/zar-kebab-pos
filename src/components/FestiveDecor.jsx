import React from 'react'

// Bulb positions along the garland wire (x, y of the wire at that point).
const GARLAND_BULBS = [[40, 13], [120, 21], [200, 25], [280, 25], [360, 21], [440, 13], [520, 21], [600, 25], [680, 25], [760, 21]]

// A still string of lights: festive without a looping animation. Colour comes from `className`.
function Garland({ className = 'lux-gold' }) {
  return (
    <svg viewBox="0 0 800 44" preserveAspectRatio="xMidYMin slice" aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 h-9 w-full sm:h-11 ${className}`}>
      <path d="M0 2 Q200 44 400 2 T800 2" fill="none" className="stroke-current opacity-40" strokeWidth="1.5" />
      {GARLAND_BULBS.map(([x, y], index) => (
        <circle key={x} cx={x} cy={y + 6} r={index % 2 ? 4 : 5} className={`fill-current ${index % 3 === 0 ? 'opacity-90' : index % 3 === 1 ? 'opacity-60' : 'opacity-35'}`} />
      ))}
    </svg>
  )
}

// The ornament of a festive event, by its `decor`. A holiday without one stays plain.
export const FESTIVE_DECOR = { garland: Garland }
