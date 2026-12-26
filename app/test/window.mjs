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
let session

async function call(method, path, body) {
  const response = await fetch(`http://127.0.0.1:4444${path}`, { method, body: body && JSON.stringify(body) })
  const { value } = await response.json()
  if (!response.ok) throw new Error(value?.message ?? response.statusText)
  return value
}
const run = (script, ...args) => call('POST', `${session}/execute/sync`, { script, args })

async function until(script, seconds = 180) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await sleep(150)) if (await run(`return !!(${script})`)) return
  throw new Error(`Timed out waiting for ${script}. Message: ${await run("return document.querySelector('#toast span').textContent")}`)
}
async function shot(name) {
  if (!shots) return
  mkdirSync(shots, { recursive: true })
  writeFileSync(join(shots, `${name}.png`), Buffer.from(await call('GET', `${session}/screenshot`), 'base64'))
}
async function press(selector) {
  const element = await call('POST', `${session}/element`, { using: 'css selector', value: selector })
  await call('POST', `${session}/element/${Object.values(element)[0]}/click`, {})
}
const click = (selector) => run('document.querySelector(arguments[0]).click()', selector)
const saved = () => until("!saving && document.querySelector('#toast span').textContent === 'Saved.'", 400)
async function saveTo() {
  await run("document.querySelector('#toast span').textContent = ''; save([active], arguments[0])", folder)
  await saved()
}
function pixel(file, x, y) {
  const data = execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=600:400', '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1e8 })
  return [...data.subarray((y * 600 + x) * 4, (y * 600 + x) * 4 + 4)]
}

before(async () => {
  driver = spawn('tauri-driver', process.env.EDGEWEBDRIVER ? ['--native-driver', join(process.env.EDGEWEBDRIVER, 'msedgedriver.exe')] : [], { stdio: 'inherit' })
  await sleep(2000)
  const { sessionId } = await call('POST', '/session', { capabilities: { alwaysMatch: { 'tauri:options': { application } } } })
  session = `/session/${sessionId}`
  await until("typeof addFiles === 'function'")
  await run("window.problems = []; addEventListener('error', (e) => problems.push(e.message)); addEventListener('unhandledrejection', (e) => problems.push(String(e.reason)))")
})
after(async () => {
  await call('DELETE', session).catch(() => {})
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
  await call('POST', `${session}/actions`, { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [
    { type: 'pointerMove', duration: 0, x: x - 30, y }, { type: 'pointerDown', button: 0 },
    { type: 'pointerMove', duration: 200, x: x + 30, y }, { type: 'pointerUp', button: 0 }
  ] }] })
  await shot('3-erase')
  await saveTo()
  assert.ok(pixel(join(folder, 'coffee-tanggal (2).png'), 300, 200)[3] < 10, 'the brush erases')
  await press('#undo')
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
  await run("document.querySelector('#toast span').textContent = ''; save([active], arguments[0])", folder)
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

  await run("save([active], arguments[0])", folder)
  await until('livePreview')
  await press('#cancel')
  await until('!saving')
  assert.ok(!existsSync(join(folder, 'my clip-tanggal (2).mp4')), 'a stopped video leaves nothing behind')
  await click('input[name=background][value=blur]')
  await sleep(300)
  await shot('7-blur')
  console.log('graphics card in use:', await run("window.answer = null; window.__TAURI__.core.invoke('gpu').then((on) => { window.answer = on }); return 0") ?? '', await until('answer !== null').then(() => run('return answer')))
  assert.deepEqual(await run('return problems'), [])
})
