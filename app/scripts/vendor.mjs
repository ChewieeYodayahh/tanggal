import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, globSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const vendor = join(import.meta.dirname, '..', 'src-tauri', 'vendor')
const windows = process.platform === 'win32'
mkdirSync(vendor, { recursive: true })

const files = [
  ['isnet.onnx', 'https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx', '60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a'],
  ['rvm.onnx', 'https://github.com/PeterL1n/RobustVideoMatting/releases/download/v1.0.0/rvm_mobilenetv3_fp32.onnx', '88d4531297118f595bf2fd60f6f566aec2e559393802d1f436c380f0cbbd2828'],
  ...(windows ? [['ffmpeg.exe', 'https://github.com/eugeneware/ffmpeg-static/releases/download/b6.1.1/ffmpeg-win32-x64.gz', '8883a3dffbd0a16cf4ef95206ea05283f78908dbfb118f73c83f4951dcc06d77']] : [])
]

for (const [name, url, sha256] of files) {
  const target = join(vendor, name)
  if (existsSync(target)) continue
  console.log(`Downloading ${name}`)
  const response = await fetch(url)
  if (!response.ok) throw new Error(`${url} returned ${response.status}`)
  const data = Buffer.from(await response.arrayBuffer())
  const actual = createHash('sha256').update(data).digest('hex')
  if (actual !== sha256) throw new Error(`${name} does not match its expected checksum`)
  writeFileSync(target, url.endsWith('.gz') ? gunzipSync(data) : data)
}

const libraries = windows ? ['onnxruntime.dll', 'DirectML.dll'] : ['libonnxruntime.so.1']
if (!libraries.every((name) => existsSync(join(vendor, name.replace('.so.1', '.so'))))) {
  const folder = mkdtempSync(join(tmpdir(), 'onnxruntime-'))
  const npm = ['pack', 'onnxruntime-node@1.31.1', '--pack-destination', folder]
  execFileSync('npm', npm, { stdio: 'inherit', shell: windows })
  execFileSync('tar', ['-xf', 'onnxruntime-node-1.31.1.tgz'], { cwd: folder })
  for (const name of libraries) {
    copyFileSync(join(folder, 'package', 'bin', 'napi-v6', process.platform, 'x64', name), join(vendor, name.replace('.so.1', '.so')))
  }
}

if (windows) {
  const redistributable = globSync('C:/Program Files*/Microsoft Visual Studio/*/*/VC/Redist/MSVC/*/x64/Microsoft.VC*.CRT').sort().at(-1)
  const source = redistributable ?? join(process.env.SystemRoot, 'System32')
  for (const name of ['msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll', 'vcruntime140.dll', 'vcruntime140_1.dll']) {
    copyFileSync(join(source, name), join(vendor, name))
  }
  console.log(`Copied the Visual C++ runtime from ${source}`)
}
console.log('Everything the app needs is in src-tauri/vendor')
