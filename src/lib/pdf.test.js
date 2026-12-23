import assert from 'node:assert/strict'
import { jpegPdf } from './pdf.js'

const jpeg = Uint8Array.from({ length: 700 }, (_, i) => (i * 37) % 256) // any bytes: the PDF only carries them
const bytes = jpegPdf(jpeg, 2000, 1000)
const text = Buffer.from(bytes).toString('latin1')

assert.ok(text.startsWith('%PDF-1.4\n') && text.endsWith('%%EOF\n'))
// every entry of the cross-reference table points at its object, and startxref at the table
const xref = Number(text.match(/startxref\n(\d+)\n/)[1])
assert.ok(text.slice(xref).startsWith('xref\n0 6\n'))
const offsets = [...text.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]))
assert.equal(offsets.length, 5)
offsets.forEach((at, i) => assert.ok(text.slice(at).startsWith(`${i + 1} 0 obj\n`), `object ${i + 1}`))
// the picture is in there untouched, on a page of the same shape
const at = text.indexOf('stream\n', text.indexOf('/DCTDecode')) + 7
assert.deepEqual(bytes.slice(at, at + jpeg.length), jpeg)
assert.match(text, /\/Length 700\b/)
assert.match(text, /\/MediaBox \[0 0 842 421\]/)
console.log('pdf: all checks passed')
