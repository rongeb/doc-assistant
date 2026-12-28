import * as XLSX from 'xlsx'

export function createExcel(lines: unknown[][], format?: string): Buffer {
  const sheet = XLSX.utils.aoa_to_sheet(lines)
  for (const cell of Object.values(sheet) as XLSX.CellObject[]) if (cell?.t === 'n' && format) cell.z = format
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, sheet, 'Tarifs')
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' })
}

/** Document Word minimal ; `body` est le contenu de <w:body>. */
export function createWord(body: string): Buffer {
  const zip = XLSX.CFB.utils.cfb_new({ fileType: 'zip' } as never)
  const add = (name: string, xml: string) => XLSX.CFB.utils.cfb_add(zip, name, Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>${xml}`))
  const w = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
  add('[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>')
  add('_rels/.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>')
  add('word/_rels/document.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  add('word/styles.xml', `<w:styles ${w}><w:style w:type="paragraph" w:styleId="Titre1"><w:name w:val="heading 1"/></w:style></w:styles>`)
  add('word/document.xml', `<w:document ${w}><w:body>${body}</w:body></w:document>`)
  return Buffer.from(XLSX.CFB.write(zip, { fileType: 'zip', type: 'buffer' } as never) as Uint8Array)
}

/** PDF minimal d'une page ; sans ligne, il ressemble à un document scanné. */
export function createPdf(lines: string[]): Buffer {
  const content = `BT /F1 12 Tf 14 TL 50 700 Td ${lines.map((l) => `(${l}) Tj T*`).join(' ')} ET`
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets = objects.map((object, i) => {
    const offset = pdf.length
    pdf += `${i + 1} 0 obj\n${object}\nendobj\n`
    return String(offset).padStart(10, '0')
  })
  const start = pdf.length
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${o} 00000 n \n`).join('')}trailer << /Size 6 /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`
  return Buffer.from(pdf, 'latin1')
}

/** Page piégée : ses balises imbriquées occupent un processeur bien plus longtemps que les délais des tests. */
export const createTrap = () => Buffer.from(`${'<div>'.repeat(60_000)}x`)
