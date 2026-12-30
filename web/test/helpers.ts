import ui from '@nuxt/ui/vue-plugin'
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils'
import { vi } from 'vitest'
import { defineComponent, h, type Component } from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { i18n } from '../src/i18n.ts'

export const { t } = i18n.global

const plugins = () => [
  i18n, ui, createRouter({ history: createMemoryHistory(), routes: [{ path: '/:rest(.*)*', component: { render: () => null } }] }),
]

/** Monte un composant comme dans l'application ; on n'agit ensuite que par ce que la personne voit. */
export function render(component: Component, props: Record<string, unknown> = {}, slots = {}) {
  const wrapper = mount(component, { props, slots, attachTo: document.body, global: { plugins: plugins() } }) as VueWrapper
  return {
    wrapper,
    text: () => wrapper.text().replace(/\s+/g, ' '),
    emitted: (name: string) => wrapper.emitted(name) ?? [],
    button: (name: string) => {
      const found = queryButton(wrapper, name)
      if (!found) throw new Error(`No button « ${name} »`)
      return found
    },
    hasButton: (name: string) => queryButton(wrapper, name) !== undefined,
    /** Champ désigné par son étiquette : échoue si elle n'y est pas reliée. */
    field: (label: string) => {
      const id = wrapper.findAll('label').find((l) => l.text() === label)?.attributes('for')
      if (!id) throw new Error(`No field « ${label} »`)
      return wrapper.get(`[id="${id}"]`)
    },
  }
}

const queryButton = (wrapper: VueWrapper, name: string) =>
  wrapper.findAll('button, a').find((b) => (b.attributes('aria-label') ?? b.text()) === name)

type View = ReturnType<typeof render>

/** Ouvre un menu au clavier et renvoie ses choix, affichés hors du composant. */
export async function openMenu(view: View, label: string) {
  await view.field(label).trigger('keydown', { key: 'ArrowDown' })
  await flushPromises()
  return [...document.querySelectorAll<HTMLElement>('[role=option]')]
}
export async function choose(view: View, label: string, name: string) {
  const option = (await openMenu(view, label)).find((o) => o.textContent!.trim() === name)
  if (!option) throw new Error(`No option « ${name} »`)
  option.focus()
  option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await flushPromises()
}

/** Fenêtre de confirmation, affichée hors du composant. */
export const dialog = () => document.querySelector<HTMLElement>('[role=dialog]')
export async function clickInDialog(name: string) {
  const found = [...dialog()!.querySelectorAll('button')].find((b) => b.textContent!.trim() === name)
  if (!found) throw new Error(`No button « ${name} » in the dialog`)
  found.click()
  await flushPromises()
}

/** Exécute un composable dans un composant, pour que ses crochets de cycle de vie s'appliquent. */
export function withSetup<T>(composable: () => T): { result: T; unmount: () => void } {
  let result!: T
  const wrapper = mount(defineComponent({
    setup() {
      result = composable()
      return () => h('div')
    },
  }), { global: { plugins: plugins() } })
  return { result, unmount: () => wrapper.unmount() }
}

/** Promesse que le test termine quand il veut. */
export function deferred<T = void>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, ko) => { resolve = ok; reject = ko })
  return { promise, resolve, reject }
}

export const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
export const failure = (error: string, status = 409) => json({ error }, status)
export const category = (name: string, documentCount = 0) => ({ id: name.toLowerCase(), name, isDefault: name === 'general', documentCount })
export const noContent = () => new Response(null, { status: 204 })

export interface Call { method: string; url: string; body: any; signal: AbortSignal | undefined }
type Reply = (call: Call) => Response | Promise<Response>

/** Remplace le réseau, seule frontière simulée. Une requête non prévue fait échouer l'appel. */
export function mockApi(routes: Record<string, Reply>) {
  const calls: Call[] = []
  vi.stubGlobal('fetch', async (url: string, options: RequestInit = {}) => {
    const call: Call = {
      method: options.method ?? 'GET', url, signal: options.signal ?? undefined,
      body: typeof options.body === 'string' ? JSON.parse(options.body) : options.body,
    }
    calls.push(call)
    const reply = routes[`${call.method} ${url}`]
    if (!reply) throw new Error(`Unexpected request: ${call.method} ${url}`)
    return reply(call)
  })
  return { calls, names: () => calls.map((c) => `${c.method} ${c.url}`) }
}
