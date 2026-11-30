import { inflateRawSync } from 'node:zlib'
import { SaxesParser } from 'saxes'

export const docxPolicy = Object.freeze({ maxEntries: 256, maxExpandedBytes: 12 * 1024 * 1024, maxEntryBytes: 8 * 1024 * 1024,
  maxXmlBytes: 2 * 1024 * 1024, maxRatio: 200, maxTextChars: 120_000, maxPages: 40, maxDepth: 64 })
const fail = (code = 'unreadable-docx') => { throw Object.assign(new Error(code), { code }) }
const decoder = new TextDecoder('utf-8', { fatal: true })
const wordNamespaces = new Set(['http://schemas.openxmlformats.org/wordprocessingml/2006/main', 'http://purl.oclc.org/ooxml/wordprocessingml/main'])
const contentNamespace = 'http://schemas.openxmlformats.org/package/2006/content-types'
const mainType = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml'

export function crc32(bytes) {
  let value = 0xffffffff
  for (const byte of bytes) {
    value ^= byte
    for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ (value & 1 ? 0xedb88320 : 0)
  }
  return (value ^ 0xffffffff) >>> 0
}

function xml(bytes, handlers = {}) {
  if (bytes.length > docxPolicy.maxXmlBytes) fail('docx-expansion-limit')
  const parser = new SaxesParser({ xmlns: true })
  let depth = 0, nodes = 0
  parser.on('doctype', () => fail('unsafe-docx'))
  parser.on('error', () => fail())
  parser.on('opentag', (tag) => {
    if (++depth > docxPolicy.maxDepth || ++nodes > 100_000) fail('docx-expansion-limit')
    handlers.open?.(tag)
  })
  parser.on('closetag', (tag) => { handlers.close?.(tag); depth-- })
  parser.on('text', (value) => handlers.text?.(value))
  parser.on('cdata', (value) => handlers.text?.(value))
  parser.write(decoder.decode(bytes)).close()
}

function archive(bytes) {
  const data = Buffer.from(bytes)
  if (data.length < 22 || data.length > 3 * 1024 * 1024) fail('docx-expansion-limit')
  // EOCD must end at EOF; reject split/ZIP64 archives and trailing polyglot data.
  let end = -1
  for (let p = data.length - 22; p >= Math.max(0, data.length - 65557); p--) {
    if (data.readUInt32LE(p) === 0x06054b50 && p + 22 + data.readUInt16LE(p + 20) === data.length) { end = p; break }
  }
  if (end < 0 || data.readUInt16LE(end + 4) || data.readUInt16LE(end + 6)) fail()
  const count = data.readUInt16LE(end + 10), size = data.readUInt32LE(end + 12), start = data.readUInt32LE(end + 16)
  if (!count || count > docxPolicy.maxEntries || count !== data.readUInt16LE(end + 8)) fail('docx-expansion-limit')
  if (start === 0xffffffff || size === 0xffffffff || start + size !== end) fail()
  const entries = new Map(), intervals = []
  let cursor = start, expanded = 0
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || data.readUInt32LE(cursor) !== 0x02014b50) fail()
    const flags = data.readUInt16LE(cursor + 8), method = data.readUInt16LE(cursor + 10)
    const crc = data.readUInt32LE(cursor + 16), compressed = data.readUInt32LE(cursor + 20), plain = data.readUInt32LE(cursor + 24)
    const nameLength = data.readUInt16LE(cursor + 28), extraLength = data.readUInt16LE(cursor + 30), commentLength = data.readUInt16LE(cursor + 32)
    const local = data.readUInt32LE(cursor + 42), next = cursor + 46 + nameLength + extraLength + commentLength
    if (next > end || !nameLength || data.readUInt16LE(cursor + 34) || (flags & ~0x80e) || ![0, 8].includes(method)) fail('unsafe-docx')
    const nameBytes = data.subarray(cursor + 46, cursor + 46 + nameLength), name = decoder.decode(nameBytes)
    if (/^[\/\\]|\\|\x00|:/.test(name) || name.split('/').some((segment) => segment === '..' || segment === '.') || entries.has(name.toLowerCase())) fail('unsafe-docx')
    const unixMode = data.readUInt32LE(cursor + 38) >>> 16
    if ((unixMode & 0xf000) === 0xa000 || /(?:vbaproject\.bin|\.docm$|^word\/(?:embeddings|activex)\/)/i.test(name)) fail('unsafe-docx')
    expanded += plain
    if (plain > docxPolicy.maxEntryBytes || expanded > docxPolicy.maxExpandedBytes || (plain > 0 && (!compressed || plain / compressed > docxPolicy.maxRatio))) fail('docx-expansion-limit')
    if (local + 30 > start || data.readUInt32LE(local) !== 0x04034b50 || data.readUInt16LE(local + 6) !== flags || data.readUInt16LE(local + 8) !== method) fail()
    const localNameLength = data.readUInt16LE(local + 26), localExtraLength = data.readUInt16LE(local + 28)
    const body = local + 30 + localNameLength + localExtraLength
    if (localNameLength !== nameLength || !data.subarray(local + 30, local + 30 + localNameLength).equals(nameBytes) || body + compressed > start) fail()
    if (!(flags & 8) && (data.readUInt32LE(local + 14) !== crc || data.readUInt32LE(local + 18) !== compressed || data.readUInt32LE(local + 22) !== plain)) fail()
    intervals.push([local, body + compressed])
    entries.set(name.toLowerCase(), { name, body, compressed, plain, crc, method })
    cursor = next
  }
  if (cursor !== end) fail()
  intervals.sort((a, b) => a[0] - b[0])
  for (let i = 1; i < intervals.length; i++) if (intervals[i][0] < intervals[i - 1][1]) fail('unsafe-docx')
  const read = (name) => {
    const entry = entries.get(name)
    if (!entry || entry.plain > docxPolicy.maxXmlBytes) fail('docx-expansion-limit')
    const compressed = data.subarray(entry.body, entry.body + entry.compressed)
    const result = entry.method === 0 ? compressed : inflateRawSync(compressed, { maxOutputLength: Math.min(entry.plain + 1, docxPolicy.maxXmlBytes) })
    if (result.length !== entry.plain || crc32(result) !== entry.crc) fail()
    return result
  }
  let validMain = false
  xml(read('[content_types].xml'), { open(tag) {
    for (const attribute of Object.values(tag.attributes)) if (/macroenabled|vbaproject/i.test(attribute.value)) fail('unsafe-docx')
    if (tag.uri === contentNamespace && tag.local === 'Override' && tag.attributes.PartName?.value === '/word/document.xml' && tag.attributes.ContentType?.value === mainType) validMain = true
  } })
  if (!validMain || !entries.has('word/document.xml')) fail()
  return { read }
}

export function validateDocx(bytes) {
  try { const zip = archive(bytes); xml(zip.read('word/document.xml')); return true }
  catch (error) { if (error.code?.endsWith('docx') || error.code === 'docx-expansion-limit') throw error; fail() }
}

export async function docxPages(bytes) {
  try {
    const zip = archive(bytes)
    let text = '', active = 0, hidden = 0, documentFound = false
    const append = (value) => { text += value; if (text.length > docxPolicy.maxTextChars) fail('text-limit') }
    xml(zip.read('word/document.xml'), {
      open(tag) {
        if (!wordNamespaces.has(tag.uri)) return
        if (tag.local === 'document') documentFound = true
        if (['del', 'moveFrom'].includes(tag.local)) hidden++
        if (tag.local === 't' && !hidden) active++
        if (!hidden && tag.local === 'tab') append('\t')
        if (!hidden && tag.local === 'br') append(Object.values(tag.attributes).some((a) => wordNamespaces.has(a.uri) && a.local === 'type' && a.value === 'page') ? '\f' : '\n')
      },
      close(tag) {
        if (!wordNamespaces.has(tag.uri)) return
        if (tag.local === 't' && !hidden) active--
        if (['p', 'tr'].includes(tag.local) && !hidden) append('\n')
        if (tag.local === 'tc' && !hidden) append('\t')
        if (['del', 'moveFrom'].includes(tag.local)) hidden--
      },
      text(value) { if (active && !hidden) append(value) },
    })
    if (!documentFound) fail()
    const pages = text.split('\f').map((page) => page.trim())
    if (pages.length > docxPolicy.maxPages) fail('page-limit')
    if (pages.join(' ').trim().length < 30) fail('no-readable-text')
    return pages
  } catch (error) {
    if (['unsafe-docx', 'unreadable-docx', 'docx-expansion-limit', 'text-limit', 'page-limit', 'no-readable-text'].includes(error.code)) throw error
    fail()
  }
}
