import { call, json } from './http.ts'

export interface Category {
  id: string
  name: string
  /** « Général » : ni renommée, ni supprimée. */
  isDefault: boolean
  /** Documents publiés ou archivés. */
  documentCount: number
}

export const fetchCategories = async (): Promise<Category[]> => (await call('/api/collections/all')).json()
export const createCategory = async (name: string) => { await call('/api/collections', json({ name })) }
export const renameCategory = async (id: string, name: string) => { await call(`/api/collections/${id}`, json({ name }, 'PATCH')) }
/** Les documents sont d'abord rangés dans la catégorie `moveTo`. */
export const deleteCategory = async (id: string, moveTo: string) => {
  await call(`/api/collections/${id}?${new URLSearchParams({ moveTo })}`, { method: 'DELETE' })
}
