import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { compareQuantities, checkStructure, canApprove } from '../src/ingestion/checks.ts'
import { convertFile } from '../src/ingestion/convert.ts'
import { walkCorpus } from '../src/ingestion/corpus.ts'
import { chunkDocument } from '../src/ingestion/chunking.ts'
import { draftMetadata, writeDocument, readDocument } from '../src/ingestion/document.ts'
import { htmlToMarkdown } from '../src/ingestion/html.ts'
import { rebuildHeadings, removeHeadersAndFooters } from '../src/ingestion/pdf.ts'
import { createExcel, createWord } from './helpers/files.ts'

describe('conversions', () => {
  const convertToText = async (...args: Parameters<typeof convertFile>) => {
    const { alerts, ...converted } = await convertFile(...args)
    return { document: writeDocument(converted), alerts }
  }

  it('Excel : montants à la française et tableau Markdown', async () => {
    const { document, alerts } = await convertToText(createExcel([['Service', 'Prix'], ['Salle | grande', 3000.5]], '#,##0.00 "€"'), 'Tarifs 2026.xlsx')
    assert.match(document, /## Tarifs\n\n\| Service \| Prix \|\n\| --- \| --- \|/)
    assert.match(document, /\| Salle \\\| grande \| 3 000,50 € \|/)
    assert.match(document, /id: tarifs-2026\n/)
    assert.deepEqual(alerts, [])
  })

  it('Word : titres et tableaux conservés', async () => {
    const p = (text: string, style = '') => `<w:p>${style && `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`
    const line = (...c: string[]) => `<w:tr>${c.map((x) => `<w:tc>${p(x)}</w:tc>`).join('')}</w:tr>`
    const { document, alerts } = await convertToText(createWord(
      p('Horaires', 'Titre1') + p('Ouvert 6 jours sur 7.') + `<w:tbl>${line('Jour', 'Durée')}${line('Lundi', '8 heures')}</w:tbl>`), 'horaires.docx')
    assert.match(document, /## Horaires\n\nOuvert 6 jours sur 7\./)
    assert.match(document, /\| Jour \| Durée \|\n\| --- \| --- \|\n\| Lundi \| 8 heures \|/)
    assert.deepEqual(alerts, [])
  })

  it('HTML : navigation retirée, titre de page gardé', async () => {
    const { document } = await convertToText(Buffer.from('<title>Site</title><nav>Menu</nav><main><h1>Aide</h1><p>Texte utile</p></main>'), 'aide.html')
    assert.match(document, /title: Aide\n[\s\S]*## Aide\n\nTexte utile/)
    assert.doesNotMatch(document, /Menu/)
  })

  it('HTML : une très grande page reste rapide, sans coller les cellules', () => {
    const start = performance.now()
    const { markdown, sourceText } = htmlToMarkdown(`<h1>A</h1><table><tr><td>10</td><td>5 €</td></tr></table>${'<p>texte</p>'.repeat(40_000)}`)
    assert.ok(performance.now() - start < 5000, 'la durée doit rester proportionnelle à la taille')
    assert.match(markdown, /^## A\n/)
    assert.match(sourceText, /^A\n10\n5 €\n/)
    assert.equal(sourceText.match(/texte\n/g)?.length, 40_000)
  })

  it('HTML : des balises très imbriquées ne font pas échouer la conversion', () => {
    const { markdown } = htmlToMarkdown(`<main>${'<div>'.repeat(3000)}<h1>Aide</h1>${'</div>'.repeat(3000)}</main>`)
    assert.equal(markdown, '## Aide')
  })

  it('Word : plusieurs paragraphes d\'une cellule restent sur une ligne', async () => {
    const p = (text: string) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`
    const row = (...cells: string[]) => `<w:tr>${cells.map((c) => `<w:tc>${c}</w:tc>`).join('')}</w:tr>`
    const { document } = await convertToText(createWord(`<w:tbl>${row(p('Jour'), p('Durée'))}${row(p('Lundi'), p('8 heures') + p('sauf fériés'))}</w:tbl>`), 'horaires.docx')
    assert.match(document, /\| Lundi \| 8 heures sauf fériés \|/)
  })

  describe('Markdown', () => {
    const convert = async (text: string | Buffer) => {
      const { meta, markdown, alerts } = await convertFile(Buffer.from(text as string), 'mes notes.md')
      return { title: meta.title, markdown, alerts, meta }
    }

    it('un titre unique nomme le document et devient ##, le reste est gardé tel quel', async () => {
      const { title, markdown, alerts, meta } = await convert('\uFEFF# Aide au **prêt**\r\n\r\n## Durée\r\n\r\n- 21 *jours*\r\n- `code`\r\n\r\n##### Détail')
      assert.equal(title, 'Aide au prêt')
      assert.equal(markdown, '## Aide au **prêt**\n\n## Durée\n\n- 21 *jours*\n- `code`\n\n##### Détail')
      assert.equal(meta.source_type, 'md')
      assert.deepEqual(alerts, [])
    })

    it('plusieurs # : tout descend d\'un niveau, sans dépasser ####', async () => {
      const { title, markdown } = await convert('# Un\n\n## A\n\n#### B\n\n# Deux\n\ntexte')
      assert.equal(title, 'mes notes')
      assert.equal(markdown, '## Un\n\n### A\n\n#### B\n\n## Deux\n\ntexte')
    })

    it('titres soulignés reconnus ; un # dans du code n\'est pas un titre', async () => {
      const { title, markdown } = await convert('Aide\n====\n\nDurée\n-----\n\n```sh\n# commentaire\n```\n\n---\n\n> # cité')
      assert.equal(title, 'Aide')
      assert.equal(markdown, '## Aide\n\n\n## Durée\n\n\n```sh\n# commentaire\n```\n\n---\n\n> # cité')
    })

    it('un tableau sans barres au bord les reçoit', async () => {
      const { markdown, alerts } = await convert('## T\n\nJour | Durée\n--- | ---\nLundi | 8 heures\nMardi \\| férié | 0 |\n\na | b')
      assert.equal(markdown, '## T\n\n| Jour | Durée |\n| --- | --- |\n| Lundi | 8 heures |\n| Mardi \\| férié | 0 |\n\na | b')
      assert.deepEqual(alerts, [])
    })

    it('l\'en-tête YAML ne donne que le titre, jamais le statut ni la catégorie', async () => {
      const { title, markdown, meta } = await convert('---\ntitle: Mon guide\nstatus: approved\ncollection: rh\napproved_by: moi\n---\n\n# Aide\n\nok')
      assert.equal(title, 'Mon guide')
      assert.equal(markdown, '## Aide\n\nok')
      assert.deepEqual([meta.status, meta.collection, meta.approved_by], ['draft', 'general', undefined])
      assert.match((await convert('---\nUne phrase\n---\n\nok')).markdown, /Une phrase/, 'de simples traits de séparation')
    })

    it('anciens encodages Windows lus, fichier binaire refusé', async () => {
      assert.equal((await convert(Buffer.from('## Été', 'latin1'))).markdown, '## Été')
      assert.equal((await convert(Buffer.from('\uFEFF## Été', 'utf16le'))).markdown, '## Été')
      await assert.rejects(convert(Buffer.from([0x50, 0x4b, 3, 4, 0, 0])), /Binary content/)
      await assert.rejects(convert('---\ntitle: x\n---\n'), { code: 'EMPTY_FILE' })
    })
  })

  it('PDF : titres devinés et pieds de page retirés', () => {
    assert.equal(rebuildHeadings('CHAPITRE 2 Emprunter\n2.1 Durée\nTexte\n2.1.1 Livres'), '## CHAPITRE 2 Emprunter\n\n### 2.1 Durée\n\nTexte\n\n#### 2.1.1 Livres')
    assert.deepEqual(removeHeadersAndFooters(['Un\nPage 1 sur 3', 'Deux\nPage 2 sur 3', 'Trois\nPage 3 sur 3']), ['Un', 'Deux', 'Trois'])
  })

  it('un fichier sans texte est distingué d\'un fichier illisible', async () => {
    await assert.rejects(convertFile(Buffer.from('<main></main>'), 'vide.html'), { code: 'EMPTY_FILE' })
  })

  it('refuse un format inconnu', async () => {
    await assert.rejects(convertFile(Buffer.from('x'), 'a.zip'), /Unsupported format/)
  })
})

describe('contrôles', () => {
  it('signale une valeur modifiée, pas une simple différence d\'écriture', () => {
    assert.deepEqual(compareQuantities('3 000 euros sous 5 jours', '3000 € sous 5 jours'), [])
    assert.equal(compareQuantities('sous 5 jours', 'sous 15 jours').length, 2)
    assert.deepEqual(compareQuantities('within 5 days', 'within').map((a) => a.params), [{ quantity: '5 day', source: 1, markdown: 0 }])
  })

  it('signale les documents mal structurés', () => {
    assert.deepEqual(checkStructure('## T\n\nok'), [])
    assert.deepEqual(checkStructure('sans titre'), [{ code: 'noHeading', params: {}, message: 'No heading from ## to ####' }])
    assert.match(checkStructure('## T\n| a | b |\n| --- | --- |\n| 1 |')[0]!.message, /^Line 4: 1 columns instead of 2$/)
    assert.match(checkStructure(`## T\n\n${'mot '.repeat(1000)}`)[0]!.message, /^Block too long/)
  })

  it('n\'autorise la validation qu\'une fois les alertes acceptées', () => {
    const alerts = checkStructure('sans titre')
    assert.equal(canApprove(alerts, []), false)
    assert.equal(canApprove(alerts, [alerts[0]!.message]), true)
  })
})

describe('documents', () => {
  it('aller-retour lecture et écriture', () => {
    const document = { meta: draftMetadata({ name: 'Été à Paris.docx', type: 'docx' }), markdown: '## Titre\n\nTexte' }
    assert.equal(document.meta.id, 'ete-a-paris')
    assert.deepEqual(readDocument(writeDocument(document)), document)
  })

  it('refuse un en-tête invalide, en disant pourquoi', () => {
    const text = writeDocument({ meta: draftMetadata({ name: 'a.md', type: 'md' }), markdown: 'x' })
    assert.throws(() => readDocument('## sans en-tête'), /Missing YAML header/)
    assert.throws(() => readDocument(text.replace('draft', 'published')), /\/status/)
    assert.throws(() => readDocument(text.replace('status:', 'effective_date: 2026-13-45\nstatus:')), /\/effective_date/)
    assert.throws(() => readDocument(text.replace('status:', 'public_url: "javascript:alert(1)"\nstatus:')), /\/public_url/)
  })

  it('le corpus fourni est valide', async () => {
    let count = 0
    for await (const entry of walkCorpus()) {
      count++
      assert.ok('document' in entry, 'error' in entry ? `${entry.path}: ${entry.error}` : '')
    }
    assert.ok(count > 0)
  })
})

describe('découpage', () => {
  const meta = { title: 'Guide', doc_version: '2', synonyms: ['notice'] }

  it('chaque section courte reste un extrait, avec son contexte', async () => {
    const chunks = await chunkDocument('## 2 Prêt\n\n### 2.1 Durée\n\n21 jours\n\n### Bilan de 2024\n\nok', meta)
    assert.deepEqual(chunks.map((c) => c.section), ['2.1', null])
    assert.equal(chunks[0]!.content, 'Guide (version 2) > 2 Prêt > 2.1 Durée\n\n21 jours')
    assert.match(chunks[0]!.indexedContent, /Related terms: notice/)
  })

  it('un long tableau est coupé par lignes, l\'en-tête répété, sans perte', async () => {
    const lines = Array.from({ length: 200 }, (_, i) => `| ligne ${i} | valeur ${i} |`)
    const chunks = await chunkDocument(`## T\n\n| Nom | Valeur |\n| --- | --- |\n${lines.join('\n')}`, meta)
    assert.ok(chunks.length > 1)
    for (const c of chunks) {
      assert.match(c.content, /\| Nom \| Valeur \|\n\| --- \| --- \|/)
      assert.ok(c.tokenCount <= 800, `${c.tokenCount} tokens`)
    }
    const all = chunks.map((c) => c.content).join('\n')
    assert.ok(lines.every((l) => all.includes(l)))
  })

  it('une très longue suite sans espace est coupée sous la limite, sans perte', async () => {
    const run = 'abcdefghij'.repeat(2000)
    const chunks = await chunkDocument(`## T\n\nAvant ${run} après`, { title: 'D' })
    assert.ok(chunks.length > 1)
    for (const c of chunks) assert.ok(c.tokenCount <= 900, String(c.tokenCount))
    const text = chunks.map((c) => c.content.replace('D > T\n\n', '')).join('').replace(/\s/g, '')
    assert.equal(text, `Avant${run}après`)
  })

  it('beaucoup de petits morceaux ne forment jamais un extrait démesuré', async () => {
    const body = Array.from({ length: 200 }, (_, i) => `Salle ${i}\n\n| Prix |\n| --- |\n| ${i} € |\n\n`).join('')
    const chunks = await chunkDocument(`## T\n\n${body}`, { title: 'D' })
    assert.ok(chunks.length > 1)
    for (const c of chunks) assert.ok(c.tokenCount <= 900, String(c.tokenCount))
  })

  it('un long texte est coupé sous la limite', async () => {
    const chunks = await chunkDocument(`## T\n\n${'Une phrase ordinaire de test. '.repeat(500)}`, meta)
    assert.ok(chunks.length > 3)
    assert.ok(chunks.every((c) => c.tokenCount <= 800))
  })
})
