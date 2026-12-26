const { invoke, Channel } = window.__TAURI__.core
const { getCurrentWebview } = window.__TAURI__.webview
const $ = (id) => document.getElementById(id)
const picked = (name) => document.querySelector(`input[name=${name}]:checked`).value
const stage = $('stage')
const view = $('view')
const viewCtx = view.getContext('2d')

const items = []
let active = null
let doc = null
let busy = false
let saving = false
let split = 0
let camera = { scale: 1, x: 0, y: 0 }
let background = { type: 'none' }
let backgroundPicture = null
let livePreview = null

const PHOTO = /\.(jpe?g|png|webp|avif|bmp|gif)$/i
const VIDEO = /\.(mp4|mov|webm|mkv|avi|m4v|wmv|mpe?g|3gp)$/i

function canvasOf(width, height) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

function copyOf(source) {
  const canvas = canvasOf(source.width, source.height)
  canvas.getContext('2d').drawImage(source, 0, 0)
  return canvas
}

const toBlob = (canvas) => new Promise((resolve, reject) =>
  canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This picture is too large to save.'))), 'image/png'))

function readable(error) {
  return String(error?.message ?? error)
}

function toast(message, { bad = false, file } = {}) {
  const box = $('toast')
  box.hidden = false
  box.className = bad ? 'bad' : ''
  box.firstElementChild.textContent = message
  const link = box.lastElementChild
  link.hidden = !file
  link.onclick = () => invoke('show', { file }).catch((error) => toast(readable(error), { bad: true }))
  clearTimeout(toast.timer)
  toast.timer = setTimeout(() => { box.hidden = true }, bad ? 9000 : 6000)
}

function showWorking(title, detail = '', value, cancellable = false) {
  $('toast').hidden = true
  $('working').hidden = false
  $('working-title').textContent = title
  $('working-detail').textContent = detail
  if (value === undefined) $('working-bar').removeAttribute('value')
  else $('working-bar').value = value
  $('cancel').hidden = !cancellable
}

function addFiles(files) {
  for (const file of files) {
    const name = file.split(/[\\/]/).at(-1)
    const video = VIDEO.test(name)
    if (!video && !PHOTO.test(name)) {
      toast(`${name} is not a photo or video Tanggal can open.`, { bad: true })
      continue
    }
    items.push({ file, name, video, status: 'waiting', subject: 'person', strokes: [], undone: [] })
  }
  if (!active && items.length) select(items[0])
  renderQueue()
  work()
}

async function readPicture(file) {
  const data = await invoke('read', { file })
  return createImageBitmap(new Blob([data]))
}

async function decode(item) {
  if (item.video) {
    item.first ??= invoke('first_frame', { file: item.file })
    const bytes = await item.first
    const [width, height] = new Uint32Array(bytes, 0, 2)
    return createImageBitmap(new ImageData(new Uint8ClampedArray(bytes, 8), width, height))
  }
  try {
    return await readPicture(item.file)
  } catch {
    throw new Error('This picture could not be opened. Try a JPG, PNG or WebP file.')
  }
}

async function work() {
  if (busy) return
  busy = true
  for (let item; (item = items.find((i) => i.status === 'waiting'));) {
    item.status = 'working'
    renderQueue()
    if (item === active) showWorking('Removing the background')
    try {
      const source = copyOf(await decode(item))
      const { width, height } = source
      const { data } = source.getContext('2d').getImageData(0, 0, width, height)
      const rgba = await invoke('matte', new Uint8Array(data.buffer), {
        headers: { width: String(width), height: String(height), subject: item.video ? item.subject : 'object' }
      })
      const cut = canvasOf(width, height)
      cut.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0)
      const small = Math.min(1, 160 / Math.max(width, height))
      const thumb = canvasOf(Math.max(1, width * small), Math.max(1, height * small))
      const ctx = thumb.getContext('2d')
      ctx.imageSmoothingQuality = 'high'
      ctx.drawImage(cut, 0, 0, thumb.width, thumb.height)
      item.cut = await toBlob(cut)
      item.thumb = URL.createObjectURL(await toBlob(thumb))
      item.status = 'ready'
    } catch (error) {
      item.status = 'error'
      item.error = readable(error)
    }
    if (item === active) await open(item, true)
    renderQueue()
  }
  busy = false
  renderPanel()
}

async function build(item) {
  const source = copyOf(await decode(item))
  const { width, height } = source
  const cut = copyOf(await createImageBitmap(item.cut))
  const pixels = cut.getContext('2d').getImageData(0, 0, width, height)
  const colors = source.getContext('2d').getImageData(0, 0, width, height)
  for (let i = 0; i < pixels.data.length; i += 4) {
    const alpha = pixels.data[i + 3]
    if (alpha === 0 || alpha === 255) continue
    colors.data[i] = pixels.data[i]
    colors.data[i + 1] = pixels.data[i + 1]
    colors.data[i + 2] = pixels.data[i + 2]
  }
  const colored = canvasOf(width, height)
  colored.getContext('2d').putImageData(colors, 0, 0)
  const built = { item, width, height, source, base: cut, colored, mask: canvasOf(width, height), cutout: canvasOf(width, height) }
  replay(built)
  return built
}

function replay(target) {
  const ctx = target.mask.getContext('2d')
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(target.base, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
  for (const stroke of target.item.strokes) paint(target, stroke, 0)
  refresh(target, 0, 0, target.width, target.height)
}

function paint(target, stroke, from) {
  const ctx = target.mask.getContext('2d')
  ctx.globalCompositeOperation = stroke.tool === 'erase' ? 'destination-out' : 'source-over'
  ctx.lineCap = ctx.lineJoin = 'round'
  ctx.lineWidth = stroke.size
  ctx.beginPath()
  const points = stroke.points.slice(Math.max(0, from - 1))
  ctx.moveTo(points[0].x, points[0].y)
  if (points.length === 1) ctx.lineTo(points[0].x + 0.01, points[0].y)
  for (const point of points.slice(1)) ctx.lineTo(point.x, point.y)
  ctx.stroke()
  ctx.globalCompositeOperation = 'source-over'
  return points
}

function refresh(target, x, y, width, height) {
  const ctx = target.cutout.getContext('2d')
  ctx.save()
  ctx.beginPath()
  ctx.rect(Math.floor(x), Math.floor(y), Math.ceil(width) + 1, Math.ceil(height) + 1)
  ctx.clip()
  ctx.globalCompositeOperation = 'copy'
  ctx.drawImage(target.colored, 0, 0)
  ctx.globalCompositeOperation = 'destination-in'
  ctx.drawImage(target.mask, 0, 0)
  ctx.restore()
}

function blurred(target) {
  const hole = canvasOf(320, 320)
  const holeCtx = hole.getContext('2d')
  holeCtx.imageSmoothingQuality = 'high'
  holeCtx.drawImage(target.source, 0, 0, 320, 320)
  holeCtx.globalCompositeOperation = 'destination-out'
  for (let i = 0; i < 4; i++) holeCtx.drawImage(target.mask, 0, 0, 320, 320)
  const soft = canvasOf(320, 320)
  const softCtx = soft.getContext('2d')
  softCtx.imageSmoothingQuality = 'high'
  let step = hole
  const steps = []
  for (const size of [160, 80, 40, 20, 10, 5, 2]) {
    const next = canvasOf(size, size)
    next.getContext('2d').drawImage(step, 0, 0, size, size)
    steps.unshift(next)
    step = next
  }
  for (const layer of steps.slice(0, 4)) for (let i = 0; i < 3; i++) softCtx.drawImage(layer, 0, 0, 320, 320)
  return soft
}

function drawBackground(ctx, target) {
  const { width, height } = target
  if (background.type === 'color') {
    ctx.fillStyle = background.color
    ctx.fillRect(0, 0, width, height)
  } else if (background.type === 'image' && backgroundPicture) {
    const scale = Math.max(width / backgroundPicture.width, height / backgroundPicture.height)
    const w = backgroundPicture.width * scale
    const h = backgroundPicture.height * scale
    ctx.save()
    ctx.beginPath()
    ctx.rect(0, 0, width, height)
    ctx.clip()
    ctx.drawImage(backgroundPicture, (width - w) / 2, (height - h) / 2, w, h)
    ctx.restore()
  } else if (background.type === 'blur') {
    target.soft ??= blurred(target)
    ctx.drawImage(target.soft, 0, 0, width, height)
  }
}

const checker = (() => {
  const tile = canvasOf(24, 24)
  const ctx = tile.getContext('2d')
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, 24, 24)
  ctx.fillStyle = '#DDE3EC'
  ctx.fillRect(0, 0, 12, 12)
  ctx.fillRect(12, 12, 12, 12)
  return viewCtx.createPattern(tile, 'repeat')
})()

function draw() {
  cancelAnimationFrame(draw.frame)
  draw.frame = requestAnimationFrame(() => {
    const ratio = devicePixelRatio
    const { clientWidth, clientHeight } = stage
    if (view.width !== Math.round(clientWidth * ratio) || view.height !== Math.round(clientHeight * ratio)) {
      view.width = Math.round(clientWidth * ratio)
      view.height = Math.round(clientHeight * ratio)
    }
    const ctx = viewCtx
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, view.width, view.height)
    placeCompare()
    if (!doc) return
    const { scale, x, y } = camera
    const { width, height } = doc
    ctx.imageSmoothingQuality = 'high'
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    ctx.fillStyle = '#FFFFFF'
    ctx.beginPath()
    ctx.roundRect(x - 8, y - 8, width * scale + 16, height * scale + 16, 12)
    ctx.fill()
    ctx.fillStyle = checker
    ctx.fillRect(x, y, width * scale, height * scale)
    ctx.setTransform(ratio * scale, 0, 0, ratio * scale, x * ratio, y * ratio)
    if (livePreview) {
      drawBackground(ctx, doc)
      ctx.drawImage(livePreview, 0, 0, width, height)
      return
    }
    if (!doc.cutout) {
      ctx.drawImage(doc.source, 0, 0)
      return
    }
    drawBackground(ctx, doc)
    if (picked('tool') === 'restore') {
      ctx.globalAlpha = 0.3
      ctx.drawImage(doc.source, 0, 0)
      ctx.globalAlpha = 1
    }
    ctx.drawImage(doc.cutout, 0, 0)
    if (split > 0) ctx.drawImage(doc.source, 0, 0, width * split, height, 0, 0, width * split, height)
  })
}

function fit() {
  if (!doc) return
  const pad = 48
  const scale = Math.min((stage.clientWidth - pad * 2) / doc.width, (stage.clientHeight - pad * 2) / doc.height)
  camera = {
    scale,
    x: (stage.clientWidth - doc.width * scale) / 2,
    y: (stage.clientHeight - doc.height * scale) / 2
  }
  draw()
}

function placeCompare() {
  const handle = $('compare')
  handle.hidden = !doc?.cutout || picked('tool') !== 'move' || saving
  if (handle.hidden) return
  handle.style.left = `${camera.x + doc.width * camera.scale * split}px`
  handle.style.top = `${camera.y}px`
  handle.style.height = `${doc.height * camera.scale}px`
  handle.setAttribute('aria-valuenow', Math.round(split * 100))
}

function peel() {
  cancelAnimationFrame(peel.frame)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const start = performance.now()
  const step = (now) => {
    const t = Math.min(1, Math.max(0, now - start) / 900)
    split = (1 - t) ** 3
    draw()
    if (t < 1) peel.frame = requestAnimationFrame(step)
  }
  split = 1
  peel.frame = requestAnimationFrame(step)
}

async function open(item, fresh = false) {
  $('working').hidden = saving ? $('working').hidden : true
  if (item.status === 'error') {
    doc = null
    toast(item.error, { bad: true })
  } else {
    try {
      const next = item.status === 'ready' ? await build(item) : null
      const source = next ? null : copyOf(await decode(item))
      if (item !== active) return
      doc = next ?? { item, source, width: source.width, height: source.height }
      if (item.status === 'ready' && !next) return open(item, true)
      if (item.status !== 'ready') showWorking('Removing the background')
      split = 0
      if (fresh && next) peel()
    } catch (error) {
      if (item === active) toast(readable(error), { bad: true })
    }
  }
  renderPanel()
  fit()
}

function select(item) {
  active = item
  doc = null
  $('toast').hidden = true
  $('working').hidden = true
  renderQueue()
  renderPanel()
  draw()
  if (item) open(item)
}

function remove(item) {
  const at = items.indexOf(item)
  items.splice(at, 1)
  if (item.thumb) URL.revokeObjectURL(item.thumb)
  if (item === active) select(items[at] ?? items[at - 1] ?? null)
  else renderQueue()
}

function renderQueue() {
  $('queue').hidden = !items.length
  $('empty').hidden = !!items.length
  $('queue').firstElementChild.replaceChildren(...items.map((item) => {
    const row = document.createElement('li')
    row.className = `${item.status} ${item === active ? 'active' : ''}`
    const button = document.createElement('button')
    button.title = item.name
    button.setAttribute('aria-label', `${item.name}, ${item.status}`)
    button.disabled = saving
    if (item.thumb) button.style.backgroundImage = `url(${item.thumb})`
    else button.textContent = { waiting: 'Waiting', working: 'Working', error: 'Failed' }[item.status]
    button.onclick = () => select(item)
    const close = document.createElement('button')
    close.className = 'remove'
    close.textContent = '×'
    close.setAttribute('aria-label', `Remove ${item.name} from the list`)
    close.disabled = saving || item.status === 'working'
    close.onclick = () => remove(item)
    row.append(button, close)
    return row
  }))
  renderPanel()
}

function renderPanel() {
  const video = !!active?.video
  const ready = active?.status === 'ready' && !!doc?.cutout && !saving
  $('filename').textContent = active ? active.name : ''
  $('subject').hidden = !video
  $('subject').disabled = saving || active?.status === 'working'
  $('refine').hidden = video
  $('refine').disabled = !ready
  $('background').disabled = saving
  $('format').hidden = !video || background.type !== 'none'
  $('format').disabled = saving
  if (video) document.querySelector(`input[name=subject][value=${active.subject}]`).checked = true
  $('subject-note').textContent = video && active.subject === 'person'
    ? 'Fast and steady. Best for talking, dancing and vlogs.'
    : 'For pets, products and everything else. Much slower.'
  $('format-note').textContent = picked('format') === '.mov'
    ? 'Large file. For Premiere, DaVinci Resolve and CapCut.'
    : 'Small file. For websites and browsers.'
  $('color-row').hidden = background.type !== 'color'
  $('save').disabled = !ready
  $('save').textContent = video ? 'Save video' : 'Save photo'
  const count = items.filter((item) => item.status === 'ready').length
  $('save-all').hidden = count < 2
  $('save-all').disabled = saving || busy
  $('save-all').textContent = `Save all ${count}`
  $('undo').disabled = !ready || !active.strokes.length
  $('redo').disabled = !ready || !active.undone.length
  $('gpu').disabled = saving || busy
}

function outputName(item) {
  const extension = !item.video ? '.png' : background.type === 'none' ? picked('format') : '.mp4'
  return `${item.name.replace(/\.[^.]+$/, '')}-tanggal${extension}`
}

async function saveItem(item, output) {
  if (!item.video) {
    const target = doc?.item === item && doc.cutout ? doc : await build(item)
    const result = canvasOf(target.width, target.height)
    const ctx = result.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    drawBackground(ctx, target)
    ctx.drawImage(target.cutout, 0, 0)
    const file = [...new TextEncoder().encode(output)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
    await invoke('write', new Uint8Array(await (await toBlob(result)).arrayBuffer()), { headers: { file } })
    return true
  }
  const progress = new Channel()
  progress.onmessage = showProgress
  return invoke('save_video', { file: item.file, output, subject: item.subject, background, progress })
}

async function save(list, folder) {
  saving = true
  let last
  let saved = 0
  try {
    for (const item of list) {
      const output = folder
        ? await invoke('free_name', { folder, name: outputName(item) })
        : await invoke('pick_output', { name: outputName(item) })
      if (!output) break
      if (item.video && item !== active) {
        active = item
        doc = await build(item)
        fit()
      }
      renderQueue()
      showWorking(`Saving ${item.name}`, '', undefined, item.video)
      if (!(await saveItem(item, output))) {
        toast('Stopped. The unfinished video was not kept.')
        break
      }
      last = output
      saved++
    }
    if (saved) toast(saved === 1 ? 'Saved.' : `Saved ${saved} files.`, { file: last })
  } catch (error) {
    toast(readable(error), { bad: true })
  }
  saving = false
  livePreview = null
  $('working').hidden = true
  renderQueue()
  draw()
}

function showProgress(bytes) {
  if (!saving) return
  const [done, total, left, width, height] = new Uint32Array(bytes, 0, 5)
  const time = left > 90 ? `about ${Math.ceil(left / 60)} minutes left` : `about ${left} seconds left`
  showWorking($('working-title').textContent, `Frame ${done} of ${total}, ${time}`, done / total, true)
  livePreview = canvasOf(width, height)
  livePreview.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(bytes, 20), width, height), 0, 0)
  draw()
}

function undo() {
  if (!doc?.cutout || !active.strokes.length || saving) return
  active.undone.push(active.strokes.pop())
  doc.soft = null
  replay(doc)
  renderPanel()
  draw()
}

function redo() {
  if (!doc?.cutout || !active.undone.length || saving) return
  active.strokes.push(active.undone.pop())
  doc.soft = null
  replay(doc)
  renderPanel()
  draw()
}

let drag = null

const toImage = (event) => ({ x: (event.offsetX - camera.x) / camera.scale, y: (event.offsetY - camera.y) / camera.scale })

function extend(event) {
  const { stroke } = drag
  const from = stroke.points.length
  stroke.points.push(toImage(event))
  const points = paint(doc, stroke, from)
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const pad = stroke.size / 2 + 2
  const x = Math.min(...xs) - pad
  const y = Math.min(...ys) - pad
  refresh(doc, x, y, Math.max(...xs) + pad - x, Math.max(...ys) + pad - y)
  draw()
}

view.addEventListener('pointerdown', (event) => {
  if (!doc) return
  view.setPointerCapture(event.pointerId)
  const tool = picked('tool')
  if (tool === 'move' || event.button !== 0 || active.video || !doc.cutout || saving) {
    drag = { x: event.clientX - camera.x, y: event.clientY - camera.y }
    return
  }
  drag = { stroke: { tool, size: Number($('size').value) / camera.scale, points: [] } }
  active.strokes.push(drag.stroke)
  active.undone = []
  extend(event)
})

view.addEventListener('pointermove', (event) => {
  const brush = $('brush')
  brush.hidden = picked('tool') === 'move' || !doc?.cutout || active.video
  brush.style.cssText = `left:${event.offsetX}px;top:${event.offsetY}px;width:${$('size').value}px;height:${$('size').value}px`
  view.style.cursor = brush.hidden ? 'grab' : 'none'
  if (!drag) return
  if (drag.stroke) return extend(event)
  camera.x = event.clientX - drag.x
  camera.y = event.clientY - drag.y
  draw()
})

view.addEventListener('pointerup', () => {
  if (drag?.stroke) doc.soft = null
  drag = null
  renderPanel()
  draw()
})
view.addEventListener('pointerleave', () => { $('brush').hidden = true })
view.addEventListener('dblclick', () => { if (picked('tool') === 'move') fit() })
view.addEventListener('wheel', (event) => {
  if (!doc) return
  event.preventDefault()
  const scale = Math.min(20, Math.max(0.02, camera.scale * Math.exp(-event.deltaY / 500)))
  const change = scale / camera.scale
  camera = { scale, x: event.offsetX - (event.offsetX - camera.x) * change, y: event.offsetY - (event.offsetY - camera.y) * change }
  draw()
}, { passive: false })

$('compare').addEventListener('pointerdown', (event) => {
  cancelAnimationFrame(peel.frame)
  $('compare').setPointerCapture(event.pointerId)
})
$('compare').addEventListener('pointermove', (event) => {
  if (!event.buttons) return
  const x = event.clientX - stage.getBoundingClientRect().left
  split = Math.min(1, Math.max(0, (x - camera.x) / (doc.width * camera.scale)))
  draw()
})
$('compare').addEventListener('keydown', (event) => {
  const step = { ArrowLeft: -0.05, ArrowRight: 0.05, Home: -1, End: 1 }[event.key]
  if (!step) return
  event.preventDefault()
  split = Math.min(1, Math.max(0, split + step))
  draw()
})

for (const button of [$('empty'), $('add')]) {
  button.addEventListener('click', async () => addFiles(await invoke('pick_files')))
}

getCurrentWebview().onDragDropEvent(({ payload }) => {
  stage.classList.toggle('over', payload.type === 'enter' || payload.type === 'over')
  if (payload.type === 'drop' && !saving) addFiles(payload.paths)
})

function setBackground(next) {
  background = next
  document.querySelector(`input[name=background][value=${next.type}]`).checked = true
  $('color-chip').style.background = $('color').value
  renderPanel()
  draw()
}

for (const input of document.querySelectorAll('input[name=background]')) {
  input.addEventListener('click', () => {
    if (input.value === 'color') setBackground({ type: 'color', color: $('color').value })
    else if (input.value !== 'image') setBackground({ type: input.value })
    else {
      setBackground(background)
      pickPicture()
    }
  })
}
async function pickPicture() {
  const file = await invoke('pick_picture')
  if (!file) return
  try {
    backgroundPicture = await readPicture(file)
    setBackground({ type: 'image', file })
  } catch {
    toast('That picture could not be opened. Try a JPG or PNG file.', { bad: true })
  }
}

for (const button of document.querySelectorAll('[data-color]')) {
  button.style.background = button.dataset.color
  button.onclick = () => {
    $('color').value = button.dataset.color
    setBackground({ type: 'color', color: button.dataset.color })
  }
}
$('color').addEventListener('input', () => setBackground({ type: 'color', color: $('color').value }))

for (const input of document.querySelectorAll('input[name=subject]')) {
  input.addEventListener('change', () => {
    Object.assign(active, { subject: input.value, status: 'waiting' })
    select(active)
    work()
  })
}
for (const input of document.querySelectorAll('input[name=tool]')) {
  input.addEventListener('change', () => {
    cancelAnimationFrame(peel.frame)
    split = 0
    draw()
  })
}
for (const input of document.querySelectorAll('input[name=format]')) input.addEventListener('change', renderPanel)
$('size').addEventListener('input', () => { $('size-label').textContent = $('size').value })
$('undo').onclick = undo
$('redo').onclick = redo
$('cancel').onclick = () => invoke('cancel')
$('save').onclick = () => save([active])
$('save-all').onclick = async () => {
  const folder = await invoke('pick_folder')
  if (folder) save(items.filter((item) => item.status === 'ready'), folder)
}
invoke('gpu').then((on) => { $('gpu-row').hidden = !on })
$('gpu').addEventListener('change', () => invoke('set_gpu', { on: $('gpu').checked }))

document.addEventListener('keydown', (event) => {
  if (!event.ctrlKey) return
  const key = event.key.toLowerCase()
  if (key === 'z' && !event.shiftKey) undo()
  else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
  else if (key === 's' && !$('save').disabled) save([active])
  else return
  event.preventDefault()
})
new ResizeObserver(fit).observe(stage)
setBackground(background)
renderQueue()
