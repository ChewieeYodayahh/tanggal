'use client'

import Image from 'next/image'
import { useState } from 'react'

const BACKGROUNDS = ['Sticker', 'Yellow', 'Blur'] as const

export function Peel() {
  const [split, setSplit] = useState(38)
  const [background, setBackground] = useState<(typeof BACKGROUNDS)[number]>('Sticker')

  return (
    <div className="peel">
      <div className={`frame ${background.toLowerCase()}`} style={{ '--split': `${split}%` } as React.CSSProperties}>
        {background === 'Blur' && <Image className="behind" src="/coffee.webp" alt="" fill sizes="(max-width: 960px) 100vw, 640px" />}
        <Image
          src={background === 'Sticker' ? '/coffee-sticker.webp' : '/coffee-cut.webp'}
          alt="The same cup, cut out by Tanggal"
          fill
          loading="eager"
          sizes="(max-width: 960px) 100vw, 640px"
        />
        <Image
          className="original"
          src="/coffee.webp"
          alt="A red cup of espresso on a wooden table"
          fill
          preload
          sizes="(max-width: 960px) 100vw, 640px"
        />
        <span className="handle" aria-hidden="true">
          <svg viewBox="0 0 24 24"><path d="m9 7-5 5 5 5M15 7l5 5-5 5" /></svg>
        </span>
        <input
          type="range"
          min="0"
          max="100"
          value={split}
          onChange={(event) => setSplit(Number(event.target.value))}
          aria-label="Drag to peel the background away"
        />
      </div>
      <div className="choices">
        <p>Drag across the photo. Then pick what goes behind it.</p>
        <div role="group" aria-label="Background">
          {BACKGROUNDS.map((name) => (
            <button key={name} type="button" aria-pressed={name === background} onClick={() => setBackground(name)}>
              {name}
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}
