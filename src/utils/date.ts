/**
 * Shared local date-time formatting and parsing utilities for task deadlines.
 */

export interface DueDateBadgeInfo {
  label: string;
  isOverdue?: boolean;
  isToday?: boolean;
  isTomorrow?: boolean;
  isUpcoming?: boolean;
}

/**
 * Format a Date or ISO string into `YYYY-MM-DDTHH:mm` in the user's local timezone
 * for `<input type="datetime-local">`.
 */
export function toDateTimeLocalValue(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";

  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

/**
 * Format a Date or ISO string into `HH:mm` in local time.
 */
export function formatTimeShort(value: Date | string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const hours = String(date.getHours()).padStart(2, "0");
  const minutes = String(date.getMinutes()).padStart(2, "0");
  return `${hours}:${minutes}`;
}

/**
 * Parse a `YYYY-MM-DDTHH:mm` or `YYYY-MM-DD` string into a local Date.
 * Date-only strings default to 23:59 local time instead of UTC midnight.
 */
export function parseDateTimeInput(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const [y, m, d] = trimmed.split("-").map(Number);
    if (!y || !m || !d) return null;
    return new Date(y, m - 1, d, 23, 59, 0, 0);
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/**
 * Format a task due date/time into a concise relative badge label.
 */
export function formatDueDateBadge(value: Date | string | null | undefined): DueDateBadgeInfo | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);

  const targetStart = new Date(date);
  targetStart.setHours(0, 0, 0, 0);

  const diffDays = Math.round((targetStart.getTime() - todayStart.getTime()) / (1000 * 60 * 60 * 24));
  const timeStr = formatTimeShort(date);

  if (diffDays < 0) {
    return { label: `Terlewat (${Math.abs(diffDays)}h)`, isOverdue: true };
  }

  if (diffDays === 0) {
    const diffMs = date.getTime() - now.getTime();
    if (diffMs < 0) {
      const minsLate = Math.max(1, Math.round(Math.abs(diffMs) / 60000));
      if (minsLate < 60) {
        return { label: `Terlewat (${minsLate}m)`, isOverdue: true };
      }
      const hoursLate = Math.round(minsLate / 60);
      return { label: `Terlewat (${hoursLate}j)`, isOverdue: true };
    }
    return { label: `Hari ini, ${timeStr}`, isToday: true };
  }

  if (diffDays === 1) {
    return { label: `Besok, ${timeStr}`, isTomorrow: true };
  }

  const dateLabel = date.toLocaleDateString("id-ID", { day: "numeric", month: "short" });
  return {
    label: `${dateLabel}, ${timeStr}`,
    isUpcoming: true,
  };
}

/**
 * Return `YYYY-MM-DD` in Asia/Jakarta (WIB) timezone.
 */
export function getWibDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/**
 * Return current WIB date key and clock parts (`hours`, `minutes`, `totalMinutes`).
 */
export function getWibClockParts(date: Date = new Date()): {
  dateKey: string;
  hours: number;
  minutes: number;
  totalMinutes: number;
} {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const lookup = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  const hours = Number(lookup.hour ?? 0) % 24;
  const minutes = Number(lookup.minute ?? 0);
  const dateKey = `${lookup.year}-${lookup.month}-${lookup.day}`;

  return {
    dateKey,
    hours,
    minutes,
    totalMinutes: hours * 60 + minutes,
  };
}

/**
 * Compute new due date when snoozing by +1 hour from the later of now or existing dueDate.
 */
export function calculateSnoozeOneHour(currentDueDate: Date | string | null | undefined, now: Date = new Date()): Date {
  const existingMs = currentDueDate ? new Date(currentDueDate).getTime() : 0;
  const baseMs = Number.isFinite(existingMs) && existingMs > now.getTime() ? existingMs : now.getTime();
  return new Date(baseMs + 60 * 60 * 1000);
}

/**
 * Move due date to the next day in WIB (Asia/Jakarta), preserving original WIB HH:mm or defaulting to 09:00 WIB.
 */
export function calculateSnoozeTomorrow(currentDueDate: Date | string | null | undefined, now: Date = new Date()): Date {
  const existing = currentDueDate ? new Date(currentDueDate) : null;
  const hasValidExisting = existing !== null && !Number.isNaN(existing.getTime());

  const baseDate = hasValidExisting && existing.getTime() > now.getTime() ? existing : now;
  const baseWib = getWibClockParts(baseDate);
  const timeWib = hasValidExisting ? getWibClockParts(existing) : { hours: 9, minutes: 0 };

  const [y, m, d] = baseWib.dateKey.split("-").map(Number);
  // Construct UTC timestamp representing WIB + 1 calendar day at target HH:mm (WIB = UTC+7)
  const utcMs = Date.UTC(y || 2026, (m || 1) - 1, (d || 1) + 1, timeWib.hours - 7, timeWib.minutes, 0, 0);
  return new Date(utcMs);
}

/**
 * Format a Date as Indonesian WIB date-time string for Telegram messages.
 */
export function formatWibDateTime(date: Date | string): string {
  return (
    new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      weekday: "short",
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(date)) + " WIB"
  );
}
