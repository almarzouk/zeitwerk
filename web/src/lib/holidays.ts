import { addDays } from "@/lib/format";

/** Public holidays of a German state, the same rules as the API uses (internal/domain/holidays). */

function easter(y: number): string {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${y}-${String(Math.floor(n / 31)).padStart(2, "0")}-${String((n % 31) + 1).padStart(2, "0")}`;
}

export function holidaysOf(state: string, y: number): Map<string, string> {
  const e = easter(y);
  const is = (...list: string[]) => list.includes(state);
  const out: [string, string, boolean][] = [
    [`${y}-01-01`, "Neujahr", true],
    [`${y}-01-06`, "Heilige Drei Könige", is("BW", "BY", "ST")],
    [`${y}-03-08`, "Internationaler Frauentag", is("BE", "MV")],
    [addDays(e, -2), "Karfreitag", true],
    [e, "Ostersonntag", is("BB")],
    [addDays(e, 1), "Ostermontag", true],
    [`${y}-05-01`, "Tag der Arbeit", true],
    [addDays(e, 39), "Christi Himmelfahrt", true],
    [addDays(e, 49), "Pfingstsonntag", is("BB")],
    [addDays(e, 50), "Pfingstmontag", true],
    [addDays(e, 60), "Fronleichnam", is("BW", "BY", "HE", "NW", "RP", "SL")],
    [`${y}-08-15`, "Mariä Himmelfahrt", is("SL")],
    [`${y}-09-20`, "Weltkindertag", is("TH")],
    [`${y}-10-03`, "Tag der Deutschen Einheit", true],
    [`${y}-10-31`, "Reformationstag", is("BB", "MV", "SN", "ST", "TH", "HB", "HH", "NI", "SH")],
    [`${y}-11-01`, "Allerheiligen", is("BW", "BY", "NW", "RP", "SL")],
    [`${y}-12-25`, "1. Weihnachtstag", true],
    [`${y}-12-26`, "2. Weihnachtstag", true],
  ];
  if (is("SN")) {
    let d = `${y}-11-22`;
    while (new Date(`${d}T12:00:00Z`).getUTCDay() !== 3) d = addDays(d, -1);
    out.push([d, "Buß- und Bettag", true]);
  }
  return new Map(out.filter((h) => h[2]).map((h) => [h[0], h[1]]));
}
