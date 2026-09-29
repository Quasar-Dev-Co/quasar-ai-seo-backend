const SCHEDULED_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/;
/**
 * Keep the wall-clock time the author picked and format it for WordPress
 * `post_date` (`Y-m-d H:i:s`). WordPress treats that value as site-local time.
 */
export function normalizeScheduledDate(value) {
    if (!value)
        return null;
    const match = value.trim().match(SCHEDULED_DATE_RE);
    if (!match)
        return null;
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const hour = Number(match[4]);
    const minute = Number(match[5]);
    const second = Number(match[6] ?? "0");
    if (month < 1 || month > 12 ||
        day < 1 || day > 31 ||
        hour > 23 || minute > 59 || second > 59) {
        return null;
    }
    const pad = (n) => String(n).padStart(2, "0");
    return `${year}-${pad(month)}-${pad(day)} ${pad(hour)}:${pad(minute)}:${pad(second)}`;
}
//# sourceMappingURL=schedule-date.js.map