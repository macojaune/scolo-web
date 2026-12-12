// Run with node --expose-gc scripts/check-libsql.mjs on the deployment platform.
// Exercise the same read/close cycle as GameService.read without touching app data.
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { createClient } from '@libsql/client'

assert.ok(global.gc, 'Start Node with --expose-gc')
const directory = await mkdtemp(join(tmpdir(), 'scolo-libsql-'))
const client = createClient({ url: 'file:' + join(directory, 'fixture.db') })
try {
  await client.execute('CREATE TABLE sample (id INTEGER PRIMARY KEY)')
  await client.execute('INSERT INTO sample VALUES (1)')
  for (let i = 1; i <= 2000; i++) {
    const transaction = await client.transaction('read')
    try {
      const result = await transaction.execute('SELECT COUNT(*) AS n FROM sample')
      assert.equal(result.rows[0].n, 1)
    } finally {
      transaction.close()
    }
    // Drain native finalizers while the client is still serving requests.
    if (i % 100 === 0) {
      global.gc()
      await setImmediate()
    }
  }
} finally {
  client.close()
  await rm(directory, { recursive: true, force: true })
}
