import MarkdownIt, { type Token } from 'markdown-it'
import { h, type VNode } from 'vue'

type Children = (VNode | string)[]

// `html: false` : une balise écrite dans le document reste du texte, elle n'est jamais interprétée
const parser = new MarkdownIt({ html: false })
const SAFE_LINK = /^(https?:|mailto:)/i

const CLASSES: Record<string, string> = {
  h1: 'text-2xl font-bold', h2: 'text-xl font-bold', h3: 'text-lg font-semibold', h4: 'font-semibold', h5: 'font-semibold', h6: 'font-semibold',
  ul: 'list-disc space-y-1 pl-6', ol: 'list-decimal space-y-1 pl-6', blockquote: 'space-y-3 border-l-4 border-accented pl-4',
  pre: 'overflow-x-auto rounded-md bg-elevated p-3 text-sm', code: 'rounded bg-elevated px-1 font-mono text-[0.9em]', hr: 'border-default',
  table: 'border-collapse text-sm', th: 'border border-accented bg-elevated px-3 py-1.5 text-left align-top', td: 'border border-accented px-3 py-1.5 align-top',
  a: 'text-primary underline',
}

/** Éléments Vue plutôt que du HTML : rien de ce que contient le document ne peut s'exécuter dans la page. */
export const renderMarkdown = (markdown: string): Children => build(parser.parse(markdown, {}))

function build(tokens: Token[]): Children {
  const root: Children = []
  const open: { token: Token; children: Children }[] = []
  for (const token of tokens) {
    const children = open.at(-1)?.children ?? root
    if (token.nesting === 1) open.push({ token, children: [] })
    else if (token.nesting === 0) children.push(...leaf(token))
    else {
      const closed = open.pop()!
      const parent = open.at(-1)?.children ?? root
      // Paragraphe implicite d'une liste serrée : son contenu, sans espacement
      if (closed.token.hidden) parent.push(...closed.children)
      else parent.push(element(closed.token, closed.children))
    }
  }
  return root
}

function leaf(token: Token): Children {
  switch (token.type) {
    case 'inline': return build(token.children ?? [])
    case 'softbreak': return ['\n']
    case 'hardbreak': return [h('br')]
    case 'hr': return [h('hr', { class: CLASSES.hr })]
    case 'code_inline': return [h('code', { class: CLASSES.code }, token.content)]
    case 'fence':
    case 'code_block': return [h('pre', { class: CLASSES.pre, tabindex: 0 }, token.content)]
    // Jamais chargée : le navigateur de la personne qui relit contacterait un site choisi par l'auteur du document
    case 'image': return [`[${token.content}]`]
    default: return [token.content]
  }
}

function element({ tag, attrs }: Token, children: Children): VNode {
  const attribute = (wanted: string) => String(attrs?.find(([name]) => name === wanted)?.[1] ?? '')
  const props = { class: CLASSES[tag] }
  if (tag === 'a') {
    const href = attribute('href')
    return SAFE_LINK.test(href) ? h('a', { ...props, href, target: '_blank', rel: 'noopener noreferrer nofollow' }, children) : h('span', children)
  }
  if (tag === 'table') return h('div', { class: 'overflow-x-auto', tabindex: 0 }, [h('table', props, children)])
  // La page a déjà ses titres h1 et h2 : ceux du document viennent en dessous
  const level = /^h([1-6])$/.exec(tag)?.[1]
  return h(level ? `h${Math.min(Number(level) + 2, 6)}` : tag, { ...props, style: attribute('style') || undefined }, children)
}
