import { readFile } from 'node:fs/promises'

export async function readSchema(dimensions: number): Promise<string> {
  const sql = await readFile(new URL('./schema.sql', import.meta.url), 'utf8')
  return sql.replace('vector(:dims)', `vector(${dimensions})`)
}
