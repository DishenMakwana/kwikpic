"use client";

import { useMemo, useState, type JSX } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from "lucide-react";
import {
  formatMonthLabel,
  formatNumber,
  formatShortDate,
} from "@/components/insights/formatters";
import type {
  HeatmapCell,
  HoveredCellState,
  ShootingHeatmapCardProps,
} from "@/types/insights";

const MONTH_NAMES = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

function getIntensityClass(count: number): string {
  if (count <= 0) return "bg-[#161b22] border-white/[0.05]";
  if (count <= 5) return "bg-[#0e4429] border-emerald-900/60";
  if (count <= 20) return "bg-[#006d32] border-emerald-700/60";
  if (count <= 60) return "bg-[#26a641] border-emerald-500/60";
  return "bg-[#39d353] border-emerald-300/60";
}

function toIsoDate(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

export function ShootingHeatmapCard({
  selectedYear,
  availableYears,
  onSelectYear,
  dailyHeatmap,
  monthlyTrend,
  hourlyActivity,
}: ShootingHeatmapCardProps): JSX.Element {
  const [hoveredCell, setHoveredCell] = useState<HoveredCellState | null>(null);

  const yearOptions = useMemo<(number | null)[]>(() => {
    const asc = [...availableYears].sort((a, b) => a - b);
    return [...asc, null];
  }, [availableYears]);

  const currentOptionIdx = yearOptions.indexOf(selectedYear);
  const canStepPrev = currentOptionIdx > 0;
  const canStepNext =
    currentOptionIdx >= 0 && currentOptionIdx < yearOptions.length - 1;

  const { weeks, monthLabels, totalInHeatmap, activeDays } = useMemo(() => {
    const countMap = new Map<string, number>();
    let total = 0;
    let days = 0;
    for (const pt of dailyHeatmap) {
      countMap.set(pt.date, pt.count);
      total += pt.count;
      if (pt.count > 0) days += 1;
    }

    const end = selectedYear ? new Date(selectedYear, 11, 31) : new Date();
    const start = selectedYear
      ? new Date(selectedYear, 0, 1)
      : new Date(end.getTime() - 364 * 86_400_000);

    // Align grid start to Sunday
    const cursor = new Date(start);
    cursor.setDate(cursor.getDate() - cursor.getDay());

    const result: HeatmapCell[][] = [];
    const labels: { colIndex: number; label: string }[] = [];
    let lastMonth = -1;

    while (cursor <= end || result.length < 53) {
      const colIndex = result.length;
      const col: HeatmapCell[] = [];
      let labelMonthForCol: number | null = null;

      for (let d = 0; d < 7; d += 1) {
        const iso = toIsoDate(cursor);
        const inRange = cursor >= start && cursor <= end;
        if (inRange && labelMonthForCol === null && cursor.getDate() <= 7) {
          const m = cursor.getMonth();
          if (m !== lastMonth) {
            labelMonthForCol = m;
          }
        }
        col.push({
          date: iso,
          count: inRange ? (countMap.get(iso) ?? 0) : 0,
          inRange,
        });
        cursor.setDate(cursor.getDate() + 1);
      }

      if (labelMonthForCol !== null) {
        const prev = labels[labels.length - 1];
        if (!prev || colIndex - prev.colIndex >= 3) {
          labels.push({
            colIndex,
            label: MONTH_NAMES[labelMonthForCol],
          });
        }
        lastMonth = labelMonthForCol;
      }

      result.push(col);
      if (result.length >= 53 && cursor > end) break;
      if (result.length >= 54) break;
    }

    return {
      weeks: result,
      monthLabels: labels,
      totalInHeatmap: total,
      activeDays: days,
    };
  }, [dailyHeatmap, selectedYear]);

  const maxHour = Math.max(1, ...hourlyActivity.map((h) => h.count));
  const maxMonth = Math.max(1, ...monthlyTrend.map((m) => m.count));
  const colCount = weeks.length;

  return (
    <div className="flex flex-col gap-5 rounded-2xl border border-white/[0.08] bg-[#111214] p-5">
      {/* Header + Year Stepper (< | Year | >) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-400">
            <CalendarDays className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">
              {formatNumber(totalInHeatmap)} photos{" "}
              {selectedYear ? `in ${selectedYear}` : "in the last 12 months"}
            </h2>
            <p className="text-xs text-zinc-400">
              {formatNumber(activeDays)} active shooting days · GitHub-style
              capture calendar
            </p>
          </div>
        </div>

        {/* Left Arrow | Year | Right Arrow */}
        <div className="inline-flex h-8 items-center overflow-hidden rounded-xl border border-white/[0.08] bg-zinc-950 text-xs">
          <button
            type="button"
            disabled={!canStepPrev}
            onClick={() =>
              canStepPrev && onSelectYear(yearOptions[currentOptionIdx - 1])
            }
            aria-label="Previous year"
            className="flex h-full items-center justify-center px-2.5 text-zinc-300 transition hover:bg-zinc-900 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="flex h-full min-w-[84px] items-center justify-center border-x border-white/[0.08] px-3 font-medium text-zinc-100">
            {selectedYear ?? "Last 12m"}
          </span>
          <button
            type="button"
            disabled={!canStepNext}
            onClick={() =>
              canStepNext && onSelectYear(yearOptions[currentOptionIdx + 1])
            }
            aria-label="Next year"
            className="flex h-full items-center justify-center px-2.5 text-zinc-300 transition hover:bg-zinc-900 hover:text-emerald-300 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* GitHub-style Full-Width Contribution Graph Box */}
      <div className="rounded-xl border border-white/[0.08] bg-[#0d1117] p-4">
        <div className="overflow-x-auto overflow-y-visible pt-1">
          <div className="min-w-[680px]">
            {/* Month Labels Row */}
            <div className="mb-1.5 flex items-center">
              <div className="w-8 shrink-0" />
              <div
                className="grid flex-1 gap-[3px]"
                style={{
                  gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
                }}
              >
                {weeks.map((_, idx) => {
                  const found = monthLabels.find((m) => m.colIndex === idx);
                  return (
                    <div
                      key={idx}
                      className="overflow-visible whitespace-nowrap text-[11px] leading-none text-zinc-400"
                    >
                      {found ? found.label : ""}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Day Labels + 7-Row Grid */}
            <div className="flex items-stretch">
              <div className="grid w-8 shrink-0 grid-rows-7 gap-[3px] pr-2 text-right text-[10px] leading-none text-zinc-400">
                <span />
                <span className="flex items-center justify-end">Mon</span>
                <span />
                <span className="flex items-center justify-end">Wed</span>
                <span />
                <span className="flex items-center justify-end">Fri</span>
                <span />
              </div>

              <div
                className="grid flex-1 gap-[3px]"
                style={{
                  gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))`,
                }}
              >
                {weeks.map((week, wIdx) => (
                  <div key={wIdx} className="grid grid-rows-7 gap-[3px]">
                    {week.map((cell, rIdx) => {
                      const isHovered =
                        hoveredCell?.date === cell.date && cell.inRange;
                      const alignRight = wIdx > colCount - 8;
                      const alignLeft = wIdx < 6;
                      return (
                        <div key={cell.date} className="relative">
                          <button
                            type="button"
                            onMouseEnter={() =>
                              cell.inRange &&
                              setHoveredCell({
                                date: cell.date,
                                count: cell.count,
                                colIndex: wIdx,
                                rowIndex: rIdx,
                              })
                            }
                            onMouseLeave={() => setHoveredCell(null)}
                            aria-label={`${cell.date}: ${cell.count} photos`}
                            className={`block aspect-square w-full rounded-[2px] border transition ${
                              cell.inRange
                                ? `${getIntensityClass(cell.count)} hover:scale-110 hover:border-zinc-200/90 hover:ring-1 hover:ring-emerald-300/60`
                                : "pointer-events-none border-transparent bg-transparent opacity-0"
                            }`}
                          />
                          {isHovered && (
                            <div
                              className={`pointer-events-none absolute bottom-full z-30 mb-2 whitespace-nowrap rounded-lg border border-white/15 bg-zinc-900/95 px-2.5 py-1 text-[11px] font-medium text-zinc-100 shadow-xl backdrop-blur-sm ${
                                alignLeft
                                  ? "left-0"
                                  : alignRight
                                    ? "right-0"
                                    : "left-1/2 -translate-x-1/2"
                              }`}
                            >
                              <span className="font-semibold text-emerald-400">
                                {cell.count > 0
                                  ? formatNumber(cell.count)
                                  : "No"}
                              </span>{" "}
                              {cell.count === 1 ? "photo" : "photos"} on{" "}
                              <span className="text-zinc-300">
                                {formatShortDate(cell.date)}
                              </span>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Footer Legend (GitHub style) */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-400">
          <span>Based on capture date (taken_at / file modified time)</span>
          <div className="flex items-center gap-1.5">
            <span>Less</span>
            {[0, 3, 12, 35, 70].map((v) => (
              <span
                key={v}
                className={`h-2.5 w-2.5 rounded-[2px] border ${getIntensityClass(v)}`}
              />
            ))}
            <span>More</span>
          </div>
        </div>
      </div>

      {/* Sub-charts: Time of Day & Monthly Trend */}
      <div className="grid grid-cols-1 gap-4 border-t border-white/[0.06] pt-4 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-zinc-300">
            <Clock className="h-3.5 w-3.5 text-zinc-400" />
            <span>Time of Day (00:00 – 23:00)</span>
          </div>
          <div className="flex h-20 items-end gap-1 rounded-xl bg-zinc-950/60 px-2.5 py-2">
            {hourlyActivity.map((h) => {
              const pct =
                h.count > 0 ? Math.max((h.count / maxHour) * 100, 6) : 3;
              return (
                <div
                  key={h.hour}
                  className="group relative flex h-full flex-1 items-end"
                  title={`${String(h.hour).padStart(2, "0")}:00 — ${formatNumber(h.count)} photos`}
                >
                  <div
                    className={`w-full rounded-t-sm transition-all ${
                      h.count > 0
                        ? "bg-emerald-500/80 group-hover:bg-emerald-400"
                        : "bg-zinc-800/70"
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
              );
            })}
          </div>
          <div className="flex justify-between text-[10px] text-zinc-500">
            <span>00:00</span>
            <span>06:00</span>
            <span>12:00</span>
            <span>18:00</span>
            <span>23:00</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-medium text-zinc-300">
            Monthly Capture Trend
          </div>
          {monthlyTrend.length > 0 ? (
            <>
              <div className="flex h-20 items-end gap-1 rounded-xl bg-zinc-950/60 px-2.5 py-2">
                {monthlyTrend.map((m) => {
                  const pct =
                    m.count > 0 ? Math.max((m.count / maxMonth) * 100, 8) : 4;
                  return (
                    <div
                      key={m.month}
                      className="group flex h-full flex-1 items-end"
                      title={`${formatMonthLabel(m.month)}: ${formatNumber(m.count)} photos`}
                    >
                      <div
                        className="w-full rounded-t-sm bg-sky-500/80 transition-all group-hover:bg-sky-400"
                        style={{ height: `${pct}%` }}
                      />
                    </div>
                  );
                })}
              </div>
              <div className="flex justify-between text-[10px] text-zinc-500">
                <span>{formatMonthLabel(monthlyTrend[0].month)}</span>
                <span>
                  {formatMonthLabel(monthlyTrend[monthlyTrend.length - 1].month)}
                </span>
              </div>
            </>
          ) : (
            <div className="flex h-20 items-center justify-center rounded-xl bg-zinc-950/60 text-xs text-zinc-500">
              No monthly trend data
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
