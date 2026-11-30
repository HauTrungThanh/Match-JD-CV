export const jobTimeZone = 'Asia/Ho_Chi_Minh'
const dayMs = 86_400_000
const vietnamOffsetMs = 7 * 60 * 60 * 1000
const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: jobTimeZone, year: 'numeric', month: '2-digit', day: '2-digit',
})

// Require ISO dates or timestamps with an explicit offset; never use the host timezone.
function parseDate(value) {
  if (typeof value !== 'string') return null
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d)(?:\.(\d{1,3}))?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(value)
  if (!match) return null
  const [, year, month, day] = match
  const calendar = new Date(`${year}-${month}-${day}T00:00:00.000Z`)
  if (!Number(year) || !Number.isFinite(calendar.getTime()) || calendar.toISOString().slice(0, 10) !== `${year}-${month}-${day}`) return null
  const date = new Date(match[4] ? value : value + 'T00:00:00.000+07:00')
  return Number.isFinite(date.getTime()) ? date : null
}

export function toIsoDateTime(value) {
  return parseDate(value)?.toISOString() ?? null
}

export function vietnamDateInput(value) {
  const date = parseDate(value)
  if (!date) return null
  const parts = Object.fromEntries(dayFormatter.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}`
}

export function vietnamDayNumber(value) {
  const day = vietnamDateInput(value)
  return day ? Date.parse(day + 'T00:00:00.000Z') / dayMs : null
}

// A calendar deadline includes the entire selected day in Vietnam.
export function endOfVietnamDay(value) {
  const day = vietnamDayNumber(value)
  return day === null ? null : new Date((day + 1) * dayMs - vietnamOffsetMs - 1).toISOString()
}

export function formatVietnamDate(value, fallback = 'Chưa công bố') {
  const day = vietnamDateInput(value)
  return day ? day.split('-').reverse().join('/') : fallback
}

export function formatPublishedTime(value, now = new Date().toISOString()) {
  const publishedDay = vietnamDayNumber(value)
  const today = vietnamDayNumber(now)
  if (publishedDay === null || today === null) return 'Chưa công bố ngày đăng'
  const days = today - publishedDay
  if (days < 0) return 'Chưa đến ngày đăng'
  return days === 0 ? 'Đăng hôm nay' : `Đăng ${days} ngày trước`
}
