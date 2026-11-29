import type { Client } from '@libsql/client'

/** Public projection of the encounter history. Each room needs one dated use. */
export async function houseEncounters(client: Client, now = Date.now()) {
  const { rows } = await client.execute({
    sql: `SELECT lower(trim(tool)) AS weapon, max(created_at) AS observed
          FROM "scolo-data"
          WHERE lower(trim(tool)) IN ('sandale', 'coutelas', 'digrain')
            AND created_at <= ?
          GROUP BY lower(trim(tool)) ORDER BY weapon`,
    args: [Math.floor(now / 1000)],
  })
  return rows.map(row => ({ weapon: String(row.weapon), occurredAt: new Date(Number(row.observed) * 1000).toISOString() }))
}
