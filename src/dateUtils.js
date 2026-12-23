// src/dateUtils.js
// Unified date formatting helpers.
// All displayed event dates must render strictly in DD.MM.YYYY format.

const MONTHS_SHORT = ['янв', 'фев', 'мар', 'апр', 'май', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек']

const pad = (n) => String(n).padStart(2, '0')

// Parses YYYY-MM-DD, DD.MM.YYYY, full ISO datetimes and the legacy "26 дек"
// form used by older records (year defaults to the current year).
export function parseDateInput(dateStr) {
  if (!dateStr) return null
  const s = String(dateStr).trim()
  if (!s) return null

  const isoDate = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/)
  if (isoDate) {
    return new Date(Date.UTC(Number(isoDate[1]), Number(isoDate[2]) - 1, Number(isoDate[3])))
  }

  const dotDate = s.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/)
  if (dotDate) {
    return new Date(Date.UTC(Number(dotDate[3]), Number(dotDate[2]) - 1, Number(dotDate[1])))
  }

  const fullIso = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]/)
  if (fullIso) {
    const d = new Date(s)
    if (!isNaN(d.getTime())) return d
  }

  const legacy = s.match(/^(\d{1,2})\s+([а-яё]+)/i)
  if (legacy) {
    const day = Number(legacy[1])
    const month = MONTHS_SHORT.indexOf(legacy[2].toLowerCase())
    if (isNaN(day) || month === -1) return null
    const now = new Date()
    return new Date(Date.UTC(now.getFullYear(), month, day))
  }

  const d = new Date(s)
  return !isNaN(d.getTime()) ? d : null
}

// Formats raw_date ("YYYY-MM-DD") or the parsed "date" value as DD.MM.YYYY.
// Returns an empty string when the date is missing or unparsable.
export function formatDateDDMMYYYY(dateStr) {
  const d = parseDateInput(dateStr)
  if (!d) return ''
  return `${pad(d.getUTCDate())}.${pad(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`
}

// Extracts "HH:MM" time from strings like "26.12.2026 • 19:00" or ISO datetimes.
export function extractEventTime(dateStr) {
  if (!dateStr) return ''
  const parts = String(dateStr).split(' • ')
  if (parts.length > 1) return parts.slice(1).join(' • ').trim()
  const time = String(dateStr).match(/\d{1,2}:\d{2}/)
  return time ? time[0] : ''
}

// Formats "DD.MM.YYYY • HH:MM" (time only when available).
export function formatEventDateTime(dateStr, timeStr) {
  const formatted = formatDateDDMMYYYY(dateStr)
  if (!formatted) return ''
  const time = timeStr || extractEventTime(dateStr)
  return time ? `${formatted} • ${time}` : formatted
}

// Normalized display date for an event: prefers raw_date, falls back to date.
export function formatEventDate(event) {
  if (!event) return ''
  const dateStr = event.rawDate || event.date || ''
  const timeStr = event.rawTime || extractEventTime(event.date || '')
  return formatEventDateTime(dateStr, timeStr)
}
