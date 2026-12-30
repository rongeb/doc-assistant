import { selectAll, selectOne } from 'css-select'
import type { AnyNode, Document, Element } from 'domhandler'
import { removeElement, textContent } from 'domutils'
import { parse, serialize } from 'parse5'
import { adapter as treeAdapter } from 'parse5-htmlparser2-tree-adapter'
import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'

const turndown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' })
turndown.use(gfm)            // sans lui, les tableaux sont perdus

const NOISE = [
  'nav', 'header', 'footer', 'aside', 'script', 'style', 'noscript', 'iframe', 'form', 'svg',
  '.cookie-banner', '.breadcrumb', '.social-share', '.related-articles',
  '[role="navigation"]', '[aria-hidden="true"]',
].join(', ')

// Du plus précis au plus large : à adapter si un site range son contenu ailleurs
const CONTENT = ['main', 'article', '#content', '.content', 'body']

export const parseHtml = (html: string): Document => parse(html, { treeAdapter })
export const innerHtml = (node: Document | Element): string => serialize(node, { treeAdapter })
export const findAll = (selector: string, root: Document) => selectAll<AnyNode, Element>(selector, root)
const findFirst = (selector: string, root: Document) => selectOne<AnyNode, Element>(selector, root)

export function htmlToMarkdown(html: string, url?: string): { title: string; markdown: string; sourceText: string } {
  const page = parseHtml(html)
  const title = ['h1', 'title'].map((s) => textContent(findFirst(s, page) ?? []).trim()).find(Boolean) ?? ''
  findAll(NOISE, page).forEach(removeElement)
  const container = CONTENT.map((s) => findFirst(s, page)).find((c) => c !== null) ?? page

  const sourceText = prepare(container.children, url)
  const markdown = turndown.turndown(innerHtml(container))
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { title, markdown, sourceText }
}

// Sans séparateur, « <td>10</td><td>5 €</td> » se lirait 105 €
const SEPARATED = new Set(['td', 'th', 'br', 'p', 'li', 'div', 'section', 'tr', 'h2', 'h3', 'h4', 'h5', 'h6'])

/**
 * Adapte titres et liens, et renvoie le texte de la page.
 * Un seul parcours, sans récursion : une recherche par balise devient très lente sur une grande page.
 */
function prepare(nodes: AnyNode[], url?: string): string {
  const text: string[] = []
  const pending: (AnyNode | string)[] = nodes.toReversed()
  while (pending.length) {
    const node = pending.pop()!
    if (typeof node === 'string') text.push(node)
    else if (node.type === 'text') text.push(node.data)
    else if ('children' in node) {
      if ('attribs' in node) {
        // Un h1 de page devient ## : le découpage travaille sur les niveaux 2 à 4
        if (node.name === 'h1') node.name = 'h2'
        if (url && node.name === 'a' && node.attribs.href !== undefined) {
          node.attribs.href = URL.parse(node.attribs.href, url)?.href ?? node.attribs.href
        }
        if (SEPARATED.has(node.name)) pending.push('\n')
      }
      for (let i = node.children.length - 1; i >= 0; i--) pending.push(node.children[i]!)
    }
  }
  return text.join('')
}
