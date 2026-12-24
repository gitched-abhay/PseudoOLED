// Generates assets/tray.png, assets/icon.png and assets/icon.ico with no dependencies.
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const assets = join(root, 'assets')
mkdirSync(assets, { recursive: true })

const table = []
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  table[n] = c >>> 0
}
function crc32(buf) {
  let crc = 0xffffffff
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, 'ascii')
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)
  return Buffer.concat([len, typeBuf, data, crcBuf])
}
function encodePng(width, height, pixels) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    pixels.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ])
}

// Pure black rounded tile with an amber pixel motif. Stands for an OLED pixel grid.
function drawIcon(size) {
  const px = Buffer.alloc(size * size * 4)
  const radius = Math.round(size * 0.22)
  const inset = Math.round(size * 0.1)
  const amber = [245, 165, 36]
  const tile = [11, 12, 14]
  const rounded = (x, y) => {
    const minX = inset
    const minY = inset
    const maxX = size - inset - 1
    const maxY = size - inset - 1
    if (x < minX || y < minY || x > maxX || y > maxY) return false
    const cx = x < minX + radius ? minX + radius : x > maxX - radius ? maxX - radius : x
    const cy = y < minY + radius ? minY + radius : y > maxY - radius ? maxY - radius : y
    return (x - cx) ** 2 + (y - cy) ** 2 <= radius * radius
  }
  const unit = Math.floor((size - inset * 2) * 0.2)
  const gap = Math.max(1, Math.round(unit * 0.22))
  const startX = Math.round((size - (unit * 3 + gap * 2)) / 2)
  const inPixel = (x, y) => {
    const gx = x - startX
    const gy = y - startX
    if (gx < 0 || gy < 0) return false
    const cell = unit + gap
    const cx = Math.floor(gx / cell)
    const cy = Math.floor(gy / cell)
    if (cx > 2 || cy > 2) return false
    const lx = gx - cx * cell
    const ly = gy - cy * cell
    if (lx >= unit || ly >= unit) return false
    if (cx === 0 && cy === 2) return false
    if (cx === 2 && cy === 2) return false
    return true
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4
      let color = [0, 0, 0, 0]
      if (rounded(x, y)) {
        if (inPixel(x, y)) color = [...amber, 255]
        else if (inPixel(x - 1, y + 1)) color = [120, 78, 14, 255]
        else color = [...tile, 255]
      }
      px[i] = color[0]
      px[i + 1] = color[1]
      px[i + 2] = color[2]
      px[i + 3] = color[3]
    }
  }
  return px
}

function makePng(size, file) {
  const png = encodePng(size, size, drawIcon(size))
  writeFileSync(join(assets, file), png)
  return png
}

makePng(32, 'tray.png')
const iconPng = makePng(256, 'icon.png')
const icoHeader = Buffer.alloc(6)
icoHeader.writeUInt16LE(0, 0)
icoHeader.writeUInt16LE(1, 2)
icoHeader.writeUInt16LE(1, 4)
const entry = Buffer.alloc(16)
entry.writeUInt16LE(1, 4)
entry.writeUInt16LE(32, 6)
entry.writeUInt32LE(iconPng.length, 8)
entry.writeUInt32LE(22, 12)
writeFileSync(join(assets, 'icon.ico'), Buffer.concat([icoHeader, entry, iconPng]))
console.log('icons written to', assets)
