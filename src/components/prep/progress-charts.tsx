"use client";

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { SectionStat, TrendPoint } from "@/server/prep/insights";

/**
 * The two charts on the progress page.
 *
 * Colours come from the theme's CSS variables rather than hex literals, so the
 * charts follow light and dark mode instead of fighting them.
 */

const AXIS = { fontSize: 11, fill: "var(--color-muted-foreground)" };

function TooltipBox({
  active,
  payload,
  label,
  suffix = "",
}: {
  active?: boolean;
  payload?: { name?: string; value?: number | string; color?: string }[];
  label?: string | number;
  suffix?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs shadow-md">
      <p className="mb-1 font-medium text-popover-foreground">{label}</p>
      {payload.map((entry, i) => (
        <p key={i} className="text-muted-foreground">
          <span className="mr-1 inline-block size-2 rounded-full" style={{ background: entry.color }} />
          {entry.name}: <span className="font-medium text-foreground">{entry.value}{suffix}</span>
        </p>
      ))}
    </div>
  );
}

export function ScoreTrendChart({ data }: { data: TrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={240}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
        <defs>
          <linearGradient id="prepScore" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" vertical={false} />
        <XAxis dataKey="label" tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} width={40} />
        <Tooltip content={<TooltipBox suffix="%" />} cursor={{ stroke: "var(--color-border)" }} />
        <Area
          type="monotone"
          dataKey="percentage"
          name="Score"
          stroke="var(--color-primary)"
          strokeWidth={2}
          fill="url(#prepScore)"
        />
        <Area
          type="monotone"
          dataKey="accuracy"
          name="Accuracy"
          stroke="var(--color-muted-foreground)"
          strokeWidth={1.5}
          strokeDasharray="4 3"
          fill="none"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Bars are coloured by how good the number is, so the weak ones read at a glance. */
function accuracyColour(value: number) {
  if (value >= 75) return "var(--color-primary)";
  if (value >= 50) return "color-mix(in oklab, var(--color-primary) 55%, var(--color-muted))";
  return "var(--color-destructive)";
}

export function SectionAccuracyChart({ data }: { data: SectionStat[] }) {
  return (
    <ResponsiveContainer width="100%" height={Math.max(160, data.length * 46)}>
      <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
        <XAxis type="number" domain={[0, 100]} tick={AXIS} tickLine={false} axisLine={false} />
        <YAxis
          type="category"
          dataKey="label"
          tick={AXIS}
          tickLine={false}
          axisLine={false}
          width={104}
          interval={0}
        />
        <Tooltip content={<TooltipBox suffix="%" />} cursor={{ fill: "var(--color-muted)", opacity: 0.4 }} />
        <Bar dataKey="accuracy" name="Accuracy" radius={[0, 6, 6, 0]} barSize={18}>
          {data.map((d) => (
            <Cell key={d.section} fill={accuracyColour(d.accuracy)} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
