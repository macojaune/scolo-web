import assert from 'node:assert/strict'
import test from 'node:test'
import { createClient } from '@libsql/client'
import { houseEncounters } from '../src/server/game/house-encounters'

test('publishes only the last dated house weapon encounter up to now', async t => {
  const client = createClient({ url: ':memory:' })
  t.after(() => client.close())
  await client.execute('CREATE TABLE "scolo-data" (tool TEXT, created_at INTEGER)')
  await client.execute(`INSERT INTO "scolo-data" VALUES ('Sandale', 1), (' sandale ', 2),
    ('coutelas', 3), ('digrain', 5), ('capes', 1), ('digrain', NULL)`)
  assert.deepEqual(await houseEncounters(client, 4000), [
    { weapon: 'coutelas', occurredAt: '1970-01-01T00:00:03.000Z' },
    { weapon: 'sandale', occurredAt: '1970-01-01T00:00:02.000Z' },
  ])
})
