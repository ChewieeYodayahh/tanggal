import Image from 'next/image'
import screenshot from '../public/app.png'
import { Peel } from './peel'

const REPO = 'https://github.com/ChewieeYodayahh/tanggal'
const DOWNLOAD = `${REPO}/releases/latest/download/Tanggal-Setup.exe`

function Download() {
  return (
    <a className="download" href={DOWNLOAD}>
      Download for Windows
    </a>
  )
}

export default function Page() {
  return (
    <>
      <header>
        <span className="wordmark">tanggal</span>
        <a href={REPO}>View the code</a>
      </header>

      <main>
        <section className="hero">
          <div>
            <h1>Peel the background off anything</h1>
            <p className="lead">
              Tanggal removes the background from photos and videos on your own PC. Your files are never uploaded.
            </p>
            <Download />
            <p className="small">Free, for Windows 10 and 11 (64-bit).</p>
          </div>
          <Peel />
        </section>

        <section className="window">
          <h2>Drop it in, clean it up, save it</h2>
          <Image
            src={screenshot}
            alt="Tanggal with a coffee cup cut out, background choices, and erase and restore brushes"
            sizes="(max-width: 1200px) 100vw, 1120px"
            placeholder="blur"
          />
          <ol>
            <li>
              <h3>Drop in photos or videos</h3>
              <p>Removal starts as soon as they land. Add a whole batch if you have one.</p>
            </li>
            <li>
              <h3>Fix the edges</h3>
              <p>Brush over a photo to erase leftovers or bring back a missing piece.</p>
            </li>
            <li>
              <h3>Save what you need</h3>
              <p>PNG, MOV or WebM with a clear background, or an MP4 with a new one. Videos keep their sound.</p>
            </li>
          </ol>
        </section>

        <section className="promises">
          <h2>
            <span>No upload.</span> <span>No account.</span> <span>No watermark.</span> <span>No length limit.</span>
          </h2>
          <p>
            Tanggal is Tagalog for “remove” or “peel off”. Everything it needs is inside the installer, so it keeps
            working when the internet doesn’t.
          </p>
        </section>

        <section className="know">
          <h2>Before you download</h2>
          <dl>
            <div>
              <dt>Windows may warn you first</dt>
              <dd>
                This is an early version and the installer isn’t signed yet, so Windows can show “Windows protected your
                PC”. A checksum is on the <a href={`${REPO}/releases`}>release page</a> if you want to verify your file.
              </dd>
            </div>
            <div>
              <dt>Videos take time</dt>
              <dd>Videos of people are the fast option. Pets, products and other subjects take much longer.</dd>
            </div>
            <div>
              <dt>It works best on clear subjects</dt>
              <dd>Sharp, well-lit photos cut cleanly. Glass, smoke and motion blur may need the brushes.</dd>
            </div>
            <div>
              <dt>HEIC photos don’t open yet</dt>
              <dd>Convert iPhone photos to JPG first.</dd>
            </div>
          </dl>
          <Download />
        </section>
      </main>

      <footer>
        <p>
          Made in Manila by <a href="https://davidjamandre.vercel.app">David Jamandre</a>. Open source under{' '}
          <a href={`${REPO}/blob/main/LICENSE`}>GPL-3.0</a>.
        </p>
        <p>
          Runs on <a href="https://github.com/xuebinqin/DIS">IS-Net</a>,{' '}
          <a href="https://github.com/PeterL1n/RobustVideoMatting">Robust Video Matting</a> and{' '}
          <a href="https://ffmpeg.org">FFmpeg</a>. Coffee photo by Rachel Michetti (CC0).
        </p>
      </footer>
    </>
  )
}
