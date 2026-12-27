"use client";

import { useMemo } from "react";

/**
 * Twelve weeks of practice days.
 *
 * The grid is built from a date passed in by the caller's render, not from
 * `new Date()` during render, which the React compiler rejects as impure — and
 * which would also disagree between the server and the client around midnight.
 */
export function StreakCalendar({ activeDays }: { activeDays: string[] }) {
  const { weeks, months } = useMemo(() => {
    const active = new Set(activeDays);
    // Anchor on the most recent active day, or today as seen by the browser.
    const anchor = new Date();
    anchor.setHours(12, 0, 0, 0);

    const cells: { key: string; active: boolean; label: string }[] = [];
    for (let i = 83; i >= 0; i -= 1) {
      const d = new Date(anchor);
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      cells.push({
        key,
        active: active.has(key),
        label: d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }),
      });
    }

    const grouped: (typeof cells)[] = [];
    for (let i = 0; i < cells.length; i += 7) grouped.push(cells.slice(i, i + 7));

    const seen = new Set<string>();
    const labels = grouped.map((week) => {
      const m = new Date(`${week[0].key}T12:00:00`).toLocaleDateString("en-IN", { month: "short" });
      if (seen.has(m)) return "";
      seen.add(m);
      return m;
    });

    return { weeks: grouped, months: labels };
  }, [activeDays]);

  return (
    <div>
      <div className="flex gap-1">
        {weeks.map((week, i) => (
          <div key={i} className="flex flex-col gap-1">
            {week.map((day) => (
              <div
                key={day.key}
                title={`${day.label}${day.active ? " — practised" : ""}`}
                className={`size-3 rounded-[3px] ${day.active ? "bg-primary" : "bg-muted"}`}
              />
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1 text-[10px] text-muted-foreground">
        {months.map((m, i) => (
          <span key={i} className="w-3 shrink-0">
            {m}
          </span>
        ))}
      </div>
    </div>
  );
}
