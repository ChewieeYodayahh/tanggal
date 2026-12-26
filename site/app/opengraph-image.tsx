import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'

export const alt = 'Tanggal, a free background remover for Windows'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'

export default async function OpenGraphImage() {
  const read = (file: string) => readFile(join(process.cwd(), 'assets', file))
  const [font, sticker] = await Promise.all([read('onest-900.ttf'), read('coffee-sticker.png')])
  return new ImageResponse(
    (
      <div style={{ display: 'flex', width: '100%', height: '100%', background: '#D6E6F2', color: '#14213D', alignItems: 'center', fontFamily: 'Onest' }}>
        <div style={{ display: 'flex', width: 610, paddingLeft: 64, fontSize: 72, lineHeight: 1.05, letterSpacing: -2 }}>
          Peel the background off anything
        </div>
        <img src={`data:image/png;base64,${sticker.toString('base64')}`} width={690} height={460} alt="" />
      </div>
    ),
    { ...size, fonts: [{ name: 'Onest', data: font, weight: 900 }] }
  )
}
