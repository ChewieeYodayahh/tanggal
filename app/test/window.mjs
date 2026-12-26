import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'

const root = resolve(import.meta.dirname, '..')
const windows = process.platform === 'win32'
const application = process.env.TANGGAL_EXE ?? join(root, 'src-tauri', 'target', 'release', windows ? 'tanggal-app.exe' : 'tanggal-app')
const ffmpeg = windows ? join(root, 'src-tauri', 'vendor', 'ffmpeg.exe') : 'ffmpeg'
const photo = join(root, 'src-tauri', 'tests', 'coffee.png')
const shots = process.env.TANGGAL_SHOTS
const folder = mkdtempSync(join(tmpdir(), 'tanggal-'))
let driver
let app

async function call(method, path, body) {
  const response = await fetch(`http://127.0.0.1:4444${path}`, { method, body: body && JSON.stringify(body) })
  const { value } = await response.json()
  if (!response.ok) throw new Error(value?.message ?? response.statusText)
  return value
}

async function openWithDriver() {
  driver = spawn('tauri-driver', { stdio: 'inherit' })
  await sleep(2000)
  const { sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application } } } })
  const session = `/session/${sessionId}`
  return {
    run: (script, ...args) => call('POST', `${session}/execute/sync`, { script, args }),
    screenshot: () => call('GET', `${session}/screenshot`),
    drag: (points) => call('POST', `${session}/actions`, { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
      { type: 'pointerMove', duration: 0, ...points[0] }, { type: 'pointerDown', button: 0 },
      ...points.slice(1).map((point) => ({ type: 'pointerMove', duration: 100, ...point })), { type: 'pointerUp', button: 0 }
    ] }] }),
    close: () => call('DELETE', session)
  }
}

async function openWithDevTools() {
  driver = spawn(application, { stdio: 'inherit', env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9222' } })
  driver.on('exit', (code) => console.log('The app closed with code', code))
  let target
  for (let i = 0; i < 120 && !target; i++) {
    await sleep(500)
    const pages = await fetch('http://127.0.0.1:9222/json').then((r) => r.json()).catch(() => [])
    target = pages.find((page) => page.type === 'page')
  }
  assert.ok(target, 'the window opens')
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail })
  const waiting = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    waiting.get(message.id)?.(message)
    waiting.delete(message.id)
  }
  let last = 0
  const send = (method, params) => new Promise((done, fail) => {
    waiting.set(++last, ({ result, error }) => (error ? fail(new Error(error.message)) : done(result)))
    socket.send(JSON.stringify({ id: last, method, params }))
  })
  const mouse = (type, point) => send('Input.dispatchMouseEvent', { type, ...point, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 })
  return {
    async run(script, ...args) {
      const expression = `(function () { ${script} }).apply(null, ${JSON.stringify(args)})`
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true })
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
      return result.value
    },
    screenshot: async () => (await send('Page.captureScreenshot', { format: 'png' })).data,
    async drag(points) {
      await mouse('mousePressed', points[0])
      for (const point of points.slice(1)) await mouse('mouseMoved', point)
      await mouse('mouseReleased', points.at(-1))
    },
    close: async () => socket.close()
  }
}

const run = (...args) => app.run(...args)

async function until(script, seconds = 180) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) if (await run(`return !!(${script})`)) return
  throw new Error(`Timed out waiting for ${script}. Message: ${await run("return document.querySelector('#toast span').textContent")}`)
}
async function shot(name) {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  writeFileSync(join(shots, `${name}.png`), Buffer.from(await app.screenshot(), 'base64'))
}
const click = (selector) => run('document.querySelector(arguments[0]).click()', selector)
const saved = () => until("!saving && document.querySelector('#toast span').textContent === 'Saved.'", 400)
async function saveTo() {
  await run("document.querySelector('#toast span').textContent = ''; void save([active], arguments[0])", folder)
  await saved()
}
function pixel(file, x, y) {
  const data = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=600:400', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1e8 })
  return [...data.subarray((y * 600 + x) * 4, (y * 600 + x) * 4 + 4)]
}

before(async () => {
  app = windows ? await openWithDevTools() : await openWithDriver()
  await until("typeof addFiles === 'function'")
  await run("window.problems = []; addEventListener('error', (e) => problems.push(e.message)); addEventListener('unhandledrejection', (e) => problems.push(String(e.reason)))")
})
after(async () => {
  await app?.close().catch(() => {})
  driver?.kill()
})

test('photo: remove, erase, undo, save', { timeout: 500000 }, async () => {
  await shot('1-empty')
  await run('addFiles([arguments[0]])', photo)
  await until("!document.querySelector('#save').disabled")
  await sleep(1300)
  await shot('2-photo')
  await saveTo()
  const first = join(folder, 'coffee-tanggal.png')
  assert.ok(pixel(first, 10, 10)[3] < 10, 'the table is removed')
  assert.ok(pixel(first, 290, 130)[3] > 245, 'the coffee is kept')

  await click('input[name=tool][value=erase]')
  const [x, y] = await run("const b = view.getBoundingClientRect(); return [Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]")
  await app.drag([{ x: x - 30, y }, { x, y }, { x: x + 30, y }])
  await shot('3-erase')
  await saveTo()
  assert.ok(pixel(join(folder, 'coffee-tanggal (2).png'), 300, 200)[3] < 10, 'the brush erases')
  await click('#undo')
  await saveTo()
  assert.ok(pixel(join(folder, 'coffee-tanggal (3).png'), 300, 200)[3] > 245, 'undo brings it back')
  await click('input[name=tool][value=move]')
})

test('video: preview, transparent save, new background, stop', { timeout: 900000 }, async () => {
  const clip = join(folder, 'my clip.mp4')
  execFileSync(ffmpeg, ['-v', 'error', '-y', '-loop', '1', '-i', photo, '-f', 'lavfi', '-i', 'sine=440', '-t', '1', '-r', '10', '-vf', 'scale=600:400', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-c:a', 'aac', clip])
  await run('addFiles([arguments[0]])', clip)
  await until("items[1]?.status === 'ready'")
  await run('select(items[1])')
  await until('doc?.cutout')
  await click('input[name=subject][value=object]')
  await until("items[1].status === 'ready' && doc?.cutout && doc.item === items[1]")
  await sleep(1300)
  await shot('4-video')
  await run("document.querySelector('#toast span').textContent = ''; void save([active], arguments[0])", folder)
  await until('livePreview')
  await shot('5-saving')
  await saved()
  const mov = join(folder, 'my clip-tanggal.mov')
  assert.ok(pixel(mov, 10, 10)[3] < 10, 'the video background is transparent')
  assert.ok(pixel(mov, 290, 130)[3] > 245, 'the video subject is kept')

  await click('input[name=background][value=color]')
  await click('[data-color="#00B140"]')
  await sleep(200)
  await shot('6-color')
  await saveTo()
  const mp4 = join(folder, 'my clip-tanggal.mp4')
  const [red, green] = pixel(mp4, 10, 10)
  assert.ok(green > 150 && red < 40, 'the new color is behind the subject')
  assert.ok(statSync(mp4).size > 1000)

  await run("void save([active], arguments[0])", folder)
  await until('livePreview')
  await click('#cancel')
  await until('!saving')
  assert.ok(!existsSync(join(folder, 'my clip-tanggal (2).mp4')), 'a stopped video leaves nothing behind')
  await click('input[name=background][value=blur]')
  await sleep(300)
  await shot('7-blur')
  console.log('graphics card in use:', await run("window.answer = null; window.__TAURI__.core.invoke('gpu').then((on) => { window.answer = on }); return 0") ?? '', await until('answer !== null').then(() => run('return answer')))
  assert.deepEqual(await run('return problems'), [])
})
