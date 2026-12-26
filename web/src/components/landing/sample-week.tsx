"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WeekPicture, type Lens } from "@/components/instrument/week-picture";
import type { Block, Rest, Row, WeekModel } from "@/components/instrument/week";
import { useNow } from "@/components/viz";
import { dayStart, isoOf } from "@/lib/clock";
import { addDays, weekStart } from "@/lib/format";
import { holidaysOf } from "@/lib/holidays";
import { useI18n } from "@/lib/i18n";

const MIN = 60_000;
/** name, job, team, shift pattern Monday to Sunday: F early, S late, B bakery, . off, X absent */
const CREW: [string, string, string, string][] = [
  ["Ada K.", "Bäckerin", "Backstube", "BBBBB.."],
  ["Timo R.", "Bäcker", "Backstube", "BBB.BB."],
  ["Lena S.", "Bäckerin", "Backstube", ".BBBBB."],
  ["Milan P.", "Konditor", "Backstube", "BXXXX.."],
  ["Rosa T.", "Verkauf", "Verkauf", "FFSFF.."],
  ["Ben W.", "Verkauf", "Verkauf", "SS.SSS."],
  ["Jule M.", "Verkauf", "Verkauf", "F.FFSF."],
  ["Emil H.", "Verkauf", "Verkauf", "SSSF.F."],
  ["Nora B.", "Aushilfe", "Verkauf", "..S.SSF"],
];
const SHIFT = { B: [210, 690], F: [345, 855], S: [690, 1215] } as const;

function sample(now: number): WeekModel {
  const monday = weekStart(isoOf(now));
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i));
  const edges = [...days, addDays(monday, 7)].map(dayStart);
  const rows = CREW.map(([name, job, team, plan], p): Row => {
    const blocks: Block[] = [];
    [...plan].forEach((c, d) => {
      if (c === "." || c === "X") return;
      const [a, z] = SHIFT[c as keyof typeof SHIFT];
      const wobble = ((p * 7 + d * 5) % 11) - 5;
      const from = edges[d] + (a + wobble) * MIN;
      const to = edges[d] + (z - wobble) * MIN;
      const noBreak = p === 1 && d === 4;
      const kind = from < now ? "worked" : "planned";
      const pause = from + (240 + wobble * 4) * MIN;
      const breaks = noBreak || (kind === "worked" && pause + 30 * MIN > now) ? [] : [{ from: pause, to: pause + 30 * MIN }];
      blocks.push({ from, to: kind === "worked" ? Math.min(to, now) : to, kind, open: kind === "worked" && to > now, draft: false, label: "", planId: null, breaks, pause: 30 * breaks.length, rules: noBreak ? ["break_6h"] : [] });
    });
    const rests: Rest[] = blocks.slice(1).map((b, i) => {
      const minutes = Math.round((b.from - blocks[i].to) / MIN);
      return { from: blocks[i].to, to: b.from, minutes, short: minutes < 660 };
    });
    const away = [...plan].flatMap((c, d) => (c === "X" ? [d] : []));
    return {
      id: String(p),
      name,
      job,
      team,
      teamId: team,
      minutes: blocks.filter((b) => b.kind === "worked").reduce((s, b) => s + (b.to - b.from) / MIN - b.pause, 0),
      blocks,
      rests,
      absences: away.length ? [{ from: edges[away[0]], to: edges[away[away.length - 1] + 1], code: "U" }] : [],
    };
  });
  return { days, edges, rows, holidays: {}, minRest: 660 };
}

/** The week ribbon of the app with an invented bakery. It starts to run when it comes into view. */
export function SampleWeek() {
  const { t } = useI18n();
  const now = useNow(60_000);
  const [lens, setLens] = useState<Lens>("all");
  const [seen, setSeen] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  // the sample week is always a full one: late on Friday, whatever day it is
  const moment = useMemo(() => {
    if (now === null) return null;
    let monday = addDays(weekStart(isoOf(now)), -7);
    // and one without a public holiday, so that the sample stays a plain working week
    while (Array.from({ length: 7 }, (_, i) => addDays(monday, i)).some((d) => holidaysOf("BY", Number(d.slice(0, 4))).has(d))) monday = addDays(monday, -7);
    return dayStart(addDays(monday, 4)) + 14 * 60 * MIN;
  }, [now]);
  const week = useMemo(() => (moment === null ? null : sample(moment)), [moment]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const o = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { threshold: 0.4 });
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return (
    <div ref={host} className="min-h-[560px]">
      {week && moment && <WeekPicture week={week} now={moment} title={t("landing.weekTitle")} note={t("landing.weekNote")} lens={lens} onLens={setLens} autoPlay={seen} />}
    </div>
  );
}
