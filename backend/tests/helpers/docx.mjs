import { deflateRawSync } from 'node:zlib'
import { crc32 } from '../../documents/docx.mjs'

export function zip(entries) {
  const local = [], central = []
  let offset = 0
  for (const [name, source, method = 8] of entries) {
    const nameBytes = Buffer.from(name), bytes = Buffer.from(source), packed = method === 0 ? bytes : deflateRawSync(bytes)
    const header = Buffer.alloc(30), directory = Buffer.alloc(46), crc = crc32(bytes)
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(0x800, 6)
    header.writeUInt16LE(method, 8); header.writeUInt32LE(crc, 14); header.writeUInt32LE(packed.length, 18)
    header.writeUInt32LE(bytes.length, 22); header.writeUInt16LE(nameBytes.length, 26)
    directory.writeUInt32LE(0x02014b50); directory.writeUInt16LE(20, 4); directory.writeUInt16LE(20, 6)
    directory.writeUInt16LE(0x800, 8); directory.writeUInt16LE(method, 10); directory.writeUInt32LE(crc, 16)
    directory.writeUInt32LE(packed.length, 20); directory.writeUInt32LE(bytes.length, 24)
    directory.writeUInt16LE(nameBytes.length, 28); directory.writeUInt32LE(offset, 42)
    local.push(header, nameBytes, packed); central.push(directory, nameBytes)
    offset += header.length + nameBytes.length + packed.length
  }
  const tail = Buffer.alloc(22), index = Buffer.concat(central)
  tail.writeUInt32LE(0x06054b50); tail.writeUInt16LE(entries.length, 8); tail.writeUInt16LE(entries.length, 10)
  tail.writeUInt32LE(index.length, 12); tail.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, index, tail])
}

export const types = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'
const relationships = '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'
export const wordXml = (body) => '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>'
const escape = (value) => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
export const syntheticDocx = (lines, extras = []) => zip([
  ['[Content_Types].xml', types], ['_rels/.rels', relationships],
  ['word/document.xml', wordXml(lines.map((line) => '<w:p><w:r><w:t xml:space="preserve">' + escape(line) + '</w:t></w:r></w:p>').join(''))], ...extras,
])
