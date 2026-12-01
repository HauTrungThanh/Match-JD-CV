import { jobMatches, jobSortTime } from '../jobs/search.mjs'

const publicPredicate = "scope = 'jobs' AND (json_extract(value, '$.state') IS NULL OR json_extract(value, '$.state') = 'Published')"
const expressions = { position: "json_extract(value, '$.title')", location: "json_extract(value, '$.location')",
  experience: "COALESCE(NULLIF(trim(json_extract(value, '$.experience')), ''), 'Chưa công bố')" }

export function localJobSearch(db) {
  const hasSort = db.prepare('PRAGMA table_info(records)').all().some((column) => column.name === 'job_sort')
  const hasIndex = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'records_jobs_seek'").get()
  if (!hasSort || !hasIndex) {
    // Additive adapter metadata only. Bound the rebuild batch, preserve entity JSON.
    db.exec('BEGIN IMMEDIATE')
    try {
      if (!hasSort) db.exec("ALTER TABLE records ADD COLUMN job_sort TEXT NOT NULL DEFAULT ''")
      let after = ''
      const page = db.prepare("SELECT key, value FROM records WHERE scope = 'jobs' AND key > ? ORDER BY key LIMIT 100")
      const updateSort = db.prepare('UPDATE records SET job_sort = ? WHERE key = ?')
      for (;;) {
        const rows = page.all(after)
        for (const row of rows) updateSort.run(jobSortTime(JSON.parse(row.value).publishedAt), row.key)
        if (rows.length < 100) break
        after = rows.at(-1).key
      }
      db.exec(`CREATE INDEX IF NOT EXISTS records_jobs_seek ON records(job_sort DESC, key DESC) WHERE ${publicPredicate}`)
      db.exec('COMMIT')
    } catch (error) { db.exec('ROLLBACK'); throw error }
  }
  for (const [field, expression] of Object.entries(expressions)) {
    db.exec(`CREATE INDEX IF NOT EXISTS records_jobs_${field} ON records(${expression}) WHERE ${publicPredicate}`)
  }
  const base = `SELECT key, value, expires, job_sort AS time FROM records INDEXED BY records_jobs_seek WHERE ${publicPredicate}`
  const first = db.prepare(`${base} ORDER BY job_sort DESC, key DESC LIMIT ?`)
  const next = db.prepare(`${base} AND (job_sort, key) < (?, ?) ORDER BY job_sort DESC, key DESC LIMIT ?`)
  db.function('jd_job_matches', { deterministic: true }, (value, q, position, location, experience) =>
    Number(jobMatches(JSON.parse(value), { q, position, location, experience })))
  const matching = `${publicPredicate} AND (expires IS NULL OR expires > ?) AND jd_job_matches(value, ?, ?, ?, ?) = 1`
  const count = db.prepare(`SELECT COUNT(*) AS total FROM records WHERE ${matching}`)
  const numbered = db.prepare(`SELECT value FROM records WHERE ${matching} ORDER BY job_sort DESC, key DESC LIMIT ? OFFSET ?`)
  return {
    async jobPage({ filters, page, take }) {
      if (!Number.isSafeInteger(page) || page < 1 || !Number.isInteger(take) || take < 1 || take > 10) throw new TypeError('Invalid job page')
      const args = [Math.floor(Date.now() / 1000), filters.q, filters.position, filters.location, filters.experience]
      // ponytail: exact totals/deep offsets scan local SQLite rows; use indexed/materialized counts before cloud rollout.
      db.exec('BEGIN')
      try {
        const total = count.get(...args).total
        const totalPages = Math.max(1, Math.ceil(total / take)), current = Math.min(page, totalPages)
        const items = numbered.all(...args, take, (current - 1) * take).map((row) => JSON.parse(row.value))
        db.exec('COMMIT')
        return { items, total, page: current, totalPages }
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
    async jobWindow({ after = null, limit = 50 } = {}) {
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new TypeError('Invalid job window')
      const rows = after ? next.all(after.time, after.key, limit + 1) : first.all(limit + 1)
      return { rows: rows.slice(0, limit).map(({ key, value, expires, time }) => ({ key, job: JSON.parse(value), expires, time })), hasMore: rows.length > limit }
    },
    async jobFacets() {
      const options = {}, truncated = {}
      for (const [field, expression] of Object.entries(expressions)) {
        const rows = db.prepare(`SELECT DISTINCT ${expression} AS label FROM records INDEXED BY records_jobs_${field} WHERE ${publicPredicate} ORDER BY ${expression} LIMIT 201`).all()
        const labels = rows.map((row) => row.label).filter((label) => typeof label === 'string' && label.trim())
        options[field] = labels.slice(0, 200); truncated[field] = rows.length > 200
      }
      return { options, truncated, optionLimit: 200 }
    },
    jobQueryPlan() {
      return db.prepare(`EXPLAIN QUERY PLAN ${base} AND (job_sort, key) < (?, ?) ORDER BY job_sort DESC, key DESC LIMIT ?`).all('2026-12-01T00:00:00.000Z', 'job:z', 51)
    },
  }
}
