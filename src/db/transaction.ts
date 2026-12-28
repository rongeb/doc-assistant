import type { Pool, PoolClient } from 'pg'

export type Queryable = Pick<Pool | PoolClient, 'query'>

export async function transaction<T>(db: Pool, run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await db.connect()
  let broken: Error | undefined
  try {
    await client.query('BEGIN')
    const result = await run(client)
    await client.query('COMMIT')
    return result
  } catch (e) {
    // Connexion perdue : on garde l'erreur d'origine, et cette connexion ne resservira pas
    await client.query('ROLLBACK').catch((err: Error) => { broken = err })
    throw e
  } finally {
    client.release(broken)
  }
}
