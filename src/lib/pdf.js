// A one-page PDF that holds one JPEG, on an A4-wide page of the same shape. A PDF can carry a JPEG as it is, so this
// needs no library: five objects, and a table saying where each one starts.
export function jpegPdf(jpeg, width, height) {
  const w = 842 // A4 landscape width, in points
  const h = Math.round((w * height) / width)
  const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`
  const objects = [
    ['<< /Type /Catalog /Pages 2 0 R >>'],
    ['<< /Type /Pages /Kids [3 0 R] /Count 1 >>'],
    [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`],
    [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream'],
    [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`],
  ]
  const encoder = new TextEncoder()
  const parts = []
  let size = 0
  const add = (part) => {
    const bytes = typeof part === 'string' ? encoder.encode(part) : part
    parts.push(bytes)
    size += bytes.length
  }
  add('%PDF-1.4\n')
  const offsets = objects.map((object, i) => {
    const at = size
    add(`${i + 1} 0 obj\n`)
    object.forEach(add)
    add('\nendobj\n')
    return at
  })
  const table = size
  add(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`)
  for (const at of offsets) add(`${String(at).padStart(10, '0')} 00000 n \n`)
  add(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${table}\n%%EOF\n`)

  const out = new Uint8Array(size)
  let at = 0
  for (const bytes of parts) {
    out.set(bytes, at)
    at += bytes.length
  }
  return out
}
