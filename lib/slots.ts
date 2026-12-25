function calendarParts(date: Date, timeZone: string): { y: string; m: string; d: string } {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(date)) if (part.type !== "literal") map[part.type] = part.value;
  return { y: map.year, m: map.month, d: map.day };
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(instant)) if (part.type !== "literal") map[part.type] = part.value;
  const hour = map.hour === "24" ? 0 : Number(map.hour);
  const asUtc = Date.UTC(Number(map.year), Number(map.month) - 1, Number(map.day), hour, Number(map.minute), Number(map.second));
  return asUtc - instant.getTime();
}

export function zonedDateTime(y: string, m: string, d: string, hhmm: string, timeZone: string): Date {
  const [hh, mm] = hhmm.split(":");
  const guess = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0));
  const offset = zoneOffsetMs(guess, timeZone);
  const first = new Date(guess.getTime() - offset);
  const offset2 = zoneOffsetMs(first, timeZone);
  return offset2 === offset ? first : new Date(guess.getTime() - offset2);
}

function plusDays(y: string, m: string, d: string, days: number): { y: string; m: string; d: string } {
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d) + days));
  return {
    y: String(date.getUTCFullYear()),
    m: String(date.getUTCMonth() + 1).padStart(2, "0"),
    d: String(date.getUTCDate()).padStart(2, "0"),
  };
}

// Kleinster Abstand zwischen zwei aufeinanderfolgenden Sendezeiten, zyklisch
// über Mitternacht (letzter Slot des Tages zum ersten des Folgetags), in
// Wanduhr-Minuten. Der Planungs-Abstand (cooldownHours) muss darunter liegen,
// sonst überspringt die Planung den engeren Tages-Slot.
export function minSlotGapMinutes(slots: readonly string[]): number {
  const minutes = [...slots]
    .filter((slot) => /^\d{2}:\d{2}$/.test(slot))
    .map((slot) => Number(slot.slice(0, 2)) * 60 + Number(slot.slice(3, 5)))
    .sort((a, b) => a - b);
  if (minutes.length < 2) throw new Error("Keine Sendezeiten");
  let gap = 24 * 60;
  for (let i = 0; i < minutes.length; i += 1) {
    const wrap = i === minutes.length - 1 ? 24 * 60 : 0;
    gap = Math.min(gap, minutes[(i + 1) % minutes.length] + wrap - minutes[i]);
  }
  return gap;
}

// Nächster Slot strikt nach `after`, in der genannten Zeitzone.
export function nextSlot(after: Date, slots: readonly string[], timeZone: string): Date {
  const times = [...slots].filter((slot) => /^\d{2}:\d{2}$/.test(slot)).sort();
  if (!times.length) throw new Error("Keine Sendezeiten");
  const start = calendarParts(after, timeZone);
  for (let day = 0; day < 10; day += 1) {
    const date = plusDays(start.y, start.m, start.d, day);
    for (const slot of times) {
      const at = zonedDateTime(date.y, date.m, date.d, slot, timeZone);
      if (at.getTime() > after.getTime()) return at;
    }
  }
  throw new Error("Keine Sendezeit in den nächsten Tagen");
}

export function upcomingSlots(after: Date, slots: readonly string[], timeZone: string, count: number): Date[] {
  const out: Date[] = [];
  let cursor = after;
  while (out.length < count) {
    const next = nextSlot(cursor, slots, timeZone);
    out.push(next);
    cursor = new Date(next.getTime() + 1000);
  }
  return out;
}
