import { mkdir, open, readFile, rm, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { validateTransaction } from './transactions.mjs'
import { localJobSearch } from './local-jobs.mjs'
import { jobSortTime } from '../jobs/search.mjs'

export async function openLocalStore(directory) {
  const uploads = join(directory, 'uploads')
  await mkdir(uploads, { recursive: true, mode: 0o700 })
  const logos = join(uploads, 'logos')
  await mkdir(logos, { recursive: true, mode: 0o700 })
  const filePath = (key, options) => join(options?.namespace === 'logos' ? logos : uploads, key)
  const db = new DatabaseSync(join(directory, 'recruiting.sqlite'))
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS records (
      key TEXT PRIMARY KEY, scope TEXT, secondary TEXT, value TEXT NOT NULL, expires INTEGER
    );
    CREATE INDEX IF NOT EXISTS records_scope ON records(scope);
    CREATE INDEX IF NOT EXISTS records_secondary ON records(secondary);
    CREATE TABLE IF NOT EXISTS rate_limits (key TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
  `)
  const jobSearch = localJobSearch(db)
  const get = db.prepare('SELECT value FROM records WHERE key = ? AND (expires IS NULL OR expires > unixepoch())')
  const list = {
    scope: db.prepare('SELECT value FROM records WHERE scope = ?'),
    secondary: db.prepare('SELECT value FROM records WHERE secondary = ?'),
  }
  const create = db.prepare('INSERT OR IGNORE INTO records (key, scope, secondary, value, expires, job_sort) VALUES (?, ?, ?, ?, ?, ?)')
  const update = db.prepare('UPDATE records SET value = ?, job_sort = ? WHERE key = ?')
  const compareAndUpdate = db.prepare('UPDATE records SET value = ?, job_sort = ? WHERE key = ? AND value = ?')
  const remove = db.prepare('DELETE FROM records WHERE key = ?')
  const compareAndRemove = db.prepare('DELETE FROM records WHERE key = ? AND value = ?')
  const purge = db.prepare('DELETE FROM rate_limits WHERE expires <= unixepoch()')
  const purgeRecords = db.prepare('DELETE FROM records WHERE expires <= unixepoch()')
  const bump = db.prepare(`
    INSERT INTO rate_limits (key, count, expires) VALUES (?, 1, ?)
    ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count
  `)

  return {
    ...jobSearch,
    async transact(operations) {
      validateTransaction(operations)
      db.exec('BEGIN IMMEDIATE')
      try {
        for (const op of operations) {
          let changed
          if (op.type === 'create') changed = create.run(op.key, op.indexes?.scope ?? null, op.indexes?.secondary ?? null, JSON.stringify(op.value), null, jobSortTime(op.value?.publishedAt)).changes === 1
          else if (op.type === 'update') changed = compareAndUpdate.run(JSON.stringify(op.value), jobSortTime(op.value?.publishedAt), op.key, JSON.stringify(op.expected)).changes === 1
          else if (op.type === 'remove') changed = compareAndRemove.run(op.key, JSON.stringify(op.expected)).changes === 1
          else changed = get.get(op.key)?.value === JSON.stringify(op.expected)
          if (!changed) { db.exec('ROLLBACK'); return false }
        }
        db.exec('COMMIT')
        return true
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    async get(key) {
      const row = get.get(key)
      return row ? JSON.parse(row.value) : null
    },
    async list(key, index = 'scope') {
      return list[index].all(key).map((row) => JSON.parse(row.value))
    },
    async page(key, { cursor = '', limit = 25 } = {}) {
      if (typeof cursor !== 'string' || !Number.isInteger(limit) || limit < 1 || limit > 100) throw new TypeError('Invalid local page')
      const rows = db.prepare('SELECT key, value FROM records WHERE scope = ? AND key > ? AND (expires IS NULL OR expires > unixepoch()) ORDER BY key LIMIT ?').all(key, cursor, limit + 1)
      return { items: rows.slice(0, limit).map((r) => JSON.parse(r.value)), cursor: rows.length > limit ? rows[limit - 1].key : null }
    },
    async create(key, value, { scope = null, secondary = null, expires = null } = {}) {
      if (expires !== null) purgeRecords.run()
      return create.run(key, scope, secondary, JSON.stringify(value), expires, jobSortTime(value?.publishedAt)).changes === 1
    },
    async createAndUpdate(key, value, { scope, secondary }, change) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const updated = compareAndUpdate.run(JSON.stringify(change.value), jobSortTime(change.value?.publishedAt), change.key, JSON.stringify(change.expected))
        const inserted = updated.changes === 1 && create.run(key, scope, secondary, JSON.stringify(value), null, jobSortTime(value?.publishedAt)).changes === 1
        db.exec(inserted ? 'COMMIT' : 'ROLLBACK')
        return inserted
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
    async update(key, value, expected) {
      if (expected !== undefined) return compareAndUpdate.run(JSON.stringify(value), jobSortTime(value?.publishedAt), key, JSON.stringify(expected)).changes === 1
      return update.run(JSON.stringify(value), jobSortTime(value?.publishedAt), key).changes === 1
    },
    async remove(key) { remove.run(key) },
    async bump(key, expires) {
      purge.run()
      return Number(bump.get(key, expires).count)
    },
    async putFile(key, bytes, options) {
      const file = await open(filePath(key, options), 'wx', 0o600)
      try { await file.writeFile(bytes) } finally { await file.close() }
    },
    async getFile(key, options) {
      const path = filePath(key, options)
      const size = (await stat(path)).size
      return { bytes: await readFile(path), size }
    },
    async removeFile(key, options) { await rm(filePath(key, options), { force: true }) },
    close() { db.close() },
  }
}
