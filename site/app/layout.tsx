import type { Metadata, Viewport } from 'next'
import { Analytics } from '@vercel/analytics/next'
import localFont from 'next/font/local'
import './globals.css'

const onest = localFont({ src: '../fonts/onest.woff2', weight: '100 900', variable: '--onest' })
const bagel = localFont({ src: '../fonts/bagel.woff2', variable: '--bagel' })

const title = 'Tanggal: free background remover for Windows'
const description = 'Remove the background from photos and videos on your own PC. No upload, no account, no watermark.'

export const metadata: Metadata = {
  metadataBase: new URL(`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL ?? 'localhost:3000'}`),
  title,
  description,
  alternates: { canonical: '/' },
  openGraph: { title, description, url: '/', type: 'website' },
  twitter: { card: 'summary_large_image' }
}

export const viewport: Viewport = { themeColor: '#D6E6F2' }

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${onest.variable} ${bagel.variable}`}>
      <body>
        {children}
        <Analytics />
      </body>
    </html>
  )
}
