"use client";

/**
 * Timeline / Gantt view (CLAUDE.md §5.2, ADR-005): SVG chart with a sticky
 * title column, vertical virtualisation, drag to move, resize to change the
 * dates, zoom, "today" line, `blocks` arrows and an "unplanned" section whose
 * issues are dragged onto the chart. Read-only with week zoom below 768px.
 */
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CalendarClock, ChevronDown, ChevronRight, GripVertical, Lock, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApp } from "@/components/app-shell/app-context";
import { canWrite } from "@/features/auth/permissions";
import { IssueTypeIcon, RISK_COLOR, RiskDot } from "@/features/issues/components/bits";
import { useUpdateIssue } from "@/features/issues/hooks";
import { ISSUE_RISKS, type IssueRow } from "@/features/issues/model";
import { blockedIssueIds } from "@/features/issues/queries";
import { FilterBar } from "@/features/views/components/filter-bar";
import { SavedViewsMenu } from "@/features/views/components/saved-views-menu";
import { useProjectData, useProjectLinks } from "@/features/views/use-project-data";
import { useViewState } from "@/features/views/use-view-state";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDate } from "@/lib/dates";
import { useIsMobile } from "@/lib/use-is-mobile";
import { cn } from "@/lib/utils";
import {
  applyDrag,
  barRect,
  dayToX,
  dropDates,
  headerTicks,
  isoOf,
  isWeekend,
  isZoom,
  localDay,
  partsOf,
  PX_PER_DAY,
  rangeWidth,
  snapDays,
  timelineRange,
  visibleDays,
  xToDay,
  ZOOMS,
  zoomStep,
  type DragMode,
  type Range,
  type Tick,
  type Zoom,
} from "../geometry";
import { buildRows, spanOf, toggleCollapsed, type TimelineRow } from "../rows";
import { EMPTY } from "@/lib/empty";

const ROW = 36;
const BAR = 18;
const BAR_Y = (ROW - BAR) / 2;
const HEADER = 48;
const HANDLE = 7;
const DEFAULT_ZOOM: Zoom = "week";
/** Horizontal scroll is tracked in steps: ticks are redrawn only when a step is crossed. */
const SCROLL_STEP = 256;

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("it-IT", { ...options, timeZone: "UTC" });
const MONTH_YEAR = fmt({ month: "long", year: "numeric" });
const MONTH_SHORT = fmt({ month: "short" });
const DAY_MONTH = fmt({ day: "numeric", month: "short" });
const WEEKDAY = fmt({ weekday: "narrow" });
const asDate = (day: number) => new Date(day * 86_400_000);
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function tickLabel(tick: Tick): string {
  const date = asDate(tick.start);
  switch (tick.unit) {
    case "day":
      return `${WEEKDAY.format(date)} ${partsOf(tick.start).date}`;
    case "week":
      return DAY_MONTH.format(date);
    case "month":
      return capitalise(MONTH_SHORT.format(date));
    case "quarter":
      return t(it.timeline.quarter, { n: partsOf(tick.start).quarter });
    case "year":
      return String(partsOf(tick.start).year);
  }
}

/** Major ticks are labelled in full ("Novembre 2026") when they are months. */
const majorLabel = (tick: Tick) =>
  tick.unit === "month" ? capitalise(MONTH_YEAR.format(asDate(tick.start))) : tickLabel(tick);

type Preview = { id: string; span: Range };
type Drag = {
  id: string;
  mode: DragMode | "plan";
  startX: number;
  scroll0: number;
  origin: Range | null;
  planned: number | null;
  moved: boolean;
};

export function TimelineView({
  projectId,
  projectKey,
  basePath = `/p/${projectKey}`,
}: {
  projectId: string;
  projectKey: string;
  /** URL of the page hosting the view (its query string holds the view state). */
  basePath?: string;
}) {
  const { member } = useApp();
  const router = useRouter();
  const state = useViewState(projectId, basePath);
  const data = useProjectData(projectId, projectKey, state.filters);
  const { data: links = EMPTY } = useProjectLinks(projectId);
  const update = useUpdateIssue();
  const mobile = useIsMobile();
  const canEdit = canWrite(member.role) && !mobile;
  const markerId = useId();

  const left = mobile ? 148 : 320;
  const zoomParam = state.param("zoom");
  const zoom: Zoom = mobile ? "week" : isZoom(zoomParam) ? zoomParam : DEFAULT_ZOOM;
  const px = PX_PER_DAY[zoom];
  const collapsedParam = state.param("collapsed") ?? "";
  const collapsed = useMemo(() => new Set(collapsedParam.split(",").filter(Boolean)), [collapsedParam]);

  const rows = useMemo(() => buildRows(data.filtered, data.byId, collapsed), [data.filtered, data.byId, collapsed]);
  const today = useMemo(() => localDay(), []);
  // The range comes from every filtered issue, so collapsing a group does not move the chart.
  const range = useMemo(() => {
    const days: number[] = [];
    for (const issue of data.filtered) {
      const span = spanOf(issue);
      if (span) days.push(span.start, span.end);
    }
    return timelineRange(days, today, zoom);
  }, [data.filtered, today, zoom]);
  const width = rangeWidth(range, px);
  const height = rows.length * ROW;
  const blocked = useMemo(() => blockedIssueIds(links), [links]);

  // --- scrolling -----------------------------------------------------------
  const scrollRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  /** Day (fractional) at the centre of the viewport: kept across zoom and range changes. */
  const anchor = useRef<number | null>(null);
  const [view, setView] = useState({ x: 0, width: 1280 });
  const [monthLabel, setMonthLabel] = useState("");

  const sync = (el: HTMLDivElement) => {
    const x = Math.floor(el.scrollLeft / SCROLL_STEP) * SCROLL_STEP;
    setView((v) => (v.x === x && v.width === el.clientWidth ? v : { x, width: el.clientWidth }));
    const firstDay = Math.min(range.end, xToDay(el.scrollLeft, range.start, px));
    setMonthLabel(capitalise(MONTH_YEAR.format(asDate(firstDay))));
  };

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (anchor.current === null) anchor.current = today + 0.5;
    el.scrollLeft = Math.max(0, (anchor.current - range.start) * px - (el.clientWidth - left) / 2);
    sync(el);
    // Re-anchor only when the scale or its origin change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, px, left]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => sync(el));
    observer.observe(el);
    return () => observer.disconnect();
    // `sync` only reads the latest scale; the observer is bound once per scale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.start, range.end, px]);

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    anchor.current = range.start + (el.scrollLeft + (el.clientWidth - left) / 2) / px;
    sync(el);
  };

  const goToday = () => {
    const el = scrollRef.current;
    if (!el) return;
    el.scrollTo({
      left: Math.max(0, (today + 0.5 - range.start) * px - (el.clientWidth - left) / 2),
      behavior: "smooth",
    });
  };

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW,
    overscan: 10,
    scrollMargin: HEADER,
  });
  const visibleRows = virtualizer.getVirtualItems().map((v) => v.index);
  const firstRow = visibleRows[0] ?? 0;
  const lastRow = visibleRows.at(-1) ?? -1;

  const visible = visibleDays(view.x, view.width - left, range, px, SCROLL_STEP * 2);
  const header = headerTicks(zoom, visible);
  const x = (day: number) => dayToX(day, range.start, px);

  // --- zoom ----------------------------------------------------------------
  const setZoom = (next: Zoom) => state.setParams({ zoom: next === DEFAULT_ZOOM ? null : next });
  const zoomRef = useRef({ zoom, setZoom, mobile });
  useEffect(() => {
    zoomRef.current = { zoom, setZoom, mobile };
  });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.key !== "+" && e.key !== "-")) return;
      const target = e.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) ||
          target.closest("[role=dialog]"))
      ) {
        return;
      }
      const current = zoomRef.current;
      if (current.mobile) return;
      e.preventDefault();
      current.setZoom(zoomStep(current.zoom, e.key === "+" ? 1 : -1));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const toggle = (id: string) => state.setParams({ collapsed: [...toggleCollapsed(collapsed, id)].join(",") || null });

  // --- editing -------------------------------------------------------------
  const [preview, setPreview] = useState<Preview | null>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);

  const keyOf = (issue: IssueRow) => `${projectKey}-${issue.number}`;
  const open = (issue: IssueRow) => router.push(`/p/${projectKey}/issues/${keyOf(issue)}`, { scroll: false });
  const editable = (issue: IssueRow) => canEdit && !issue.archived_at;
  const spanFor = (issue: IssueRow, span: Range) => (preview?.id === issue.id ? preview.span : span);

  const commit = (issue: IssueRow, span: Range) => {
    const patch = { start_date: isoOf(span.start), due_date: isoOf(span.end) };
    if (patch.start_date === issue.start_date && patch.due_date === issue.due_date) return setPreview(null);
    // The preview stays until the server answers: the optimistic cache already shows
    // the new dates by then, and a failure rolls back with a toast (useUpdateIssue).
    setPreview({ id: issue.id, span });
    update.mutate({ id: issue.id, patch }, { onSettled: () => setPreview((p) => (p?.id === issue.id ? null : p)) });
  };

  const startDrag = (e: React.PointerEvent, issue: IssueRow, span: Range | null, mode: Drag["mode"]) => {
    if (e.button !== 0 || !editable(issue)) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      id: issue.id,
      mode,
      startX: e.clientX,
      scroll0: scrollRef.current?.scrollLeft ?? 0,
      origin: span,
      planned: issue.planned_days,
      moved: false,
    };
  };

  const moveDrag = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX + ((scrollRef.current?.scrollLeft ?? 0) - d.scroll0);
    if (Math.abs(dx) > 3) d.moved = true;
    if (!d.moved) return;
    let span: Range | null;
    if (d.mode === "plan") {
      const rect = svgRef.current?.getBoundingClientRect();
      const chartX = rect ? e.clientX - rect.left : -1;
      const inChart = rect && chartX >= (scrollRef.current?.scrollLeft ?? 0) && e.clientX <= rect.right;
      span = inChart ? dropDates(xToDay(chartX, range.start, px), d.planned) : null;
    } else {
      span = applyDrag(d.mode, d.origin!.start, d.origin!.end, snapDays(dx, px));
    }
    setPreview((p) => {
      if (!span) return p?.id === d.id ? null : p;
      return p?.id === d.id && p.span.start === span.start && p.span.end === span.end ? p : { id: d.id, span };
    });
  };

  const endDrag = (e: React.PointerEvent, issue: IssueRow, cancelled = false) => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (d.moved) {
      // The click that follows a drag must not open the detail panel.
      suppressClick.current = true;
      setTimeout(() => (suppressClick.current = false), 0);
    }
    if (cancelled || !d.moved || preview?.id !== d.id) return setPreview(null);
    commit(issue, preview.span);
  };

  const onBarClick = (issue: IssueRow) => {
    if (suppressClick.current) return;
    open(issue);
  };

  const onBarKeyDown = (e: React.KeyboardEvent, issue: IssueRow, span: Range) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      return open(issue);
    }
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || !editable(issue)) return;
    e.preventDefault();
    const mode: DragMode = e.shiftKey ? "resize-end" : e.altKey ? "resize-start" : "move";
    commit(issue, applyDrag(mode, span.start, span.end, e.key === "ArrowRight" ? 1 : -1));
  };

  // --- arrows --------------------------------------------------------------
  const arrows = useMemo(() => {
    const at = new Map<string, { index: number; span: Range }>();
    rows.forEach((row, index) => {
      if (row.kind === "issue") at.set(row.issue.id, { index, span: row.span });
      else if (row.kind === "group" && row.epic && row.span) at.set(row.epic.id, { index, span: row.span });
    });
    return links
      .filter((l) => l.kind === "blocks" && at.has(l.from_issue_id) && at.has(l.to_issue_id))
      .map((l) => ({
        id: l.id,
        from: at.get(l.from_issue_id)!,
        to: at.get(l.to_issue_id)!,
        fromId: l.from_issue_id,
        toId: l.to_issue_id,
      }));
  }, [rows, links]);

  // Counted on the data, not on the rows: collapsing a group must not change it.
  const plannedCount = data.filtered.filter((i) => i.type !== "epic" && spanOf(i)).length;
  const unplannedCount = rows.find((r) => r.kind === "section")?.count ?? 0;
  const showWeekends = zoom === "day" || zoom === "week";

  const zoomControls = mobile ? null : (
    <div className="flex items-center gap-1">
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={it.timeline.zoomOut}
        title={it.timeline.zoomOut}
        disabled={zoom === ZOOMS.at(-1)}
        onClick={() => setZoom(zoomStep(zoom, -1))}
      >
        <ZoomOut />
      </Button>
      <Select value={zoom} onValueChange={(v) => setZoom(v as Zoom)}>
        <SelectTrigger size="sm" aria-label={it.timeline.zoom} className="w-32">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ZOOMS.map((z) => (
            <SelectItem key={z} value={z}>
              {it.timeline.zooms[z]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button
        variant="outline"
        size="icon-sm"
        aria-label={it.timeline.zoomIn}
        title={it.timeline.zoomIn}
        disabled={zoom === ZOOMS[0]}
        onClick={() => setZoom(zoomStep(zoom, 1))}
      >
        <ZoomIn />
      </Button>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        filters={state.filters}
        onChange={state.setFilters}
        options={{ statuses: data.statuses, members: data.members, labels: data.labels, epics: data.epics }}
      >
        {zoomControls}
        <Button variant="outline" size="sm" onClick={goToday} title={it.timeline.goToday}>
          <CalendarClock />
          {it.timeline.today}
        </Button>
        <SavedViewsMenu projectId={projectId} state={state} kind="timeline" />
      </FilterBar>

      <div
        ref={scrollRef}
        onScroll={onScroll}
        className="relative h-[calc(100dvh-16rem)] min-h-80 overflow-auto rounded-lg border"
        role="region"
        aria-label={t(it.timeline.caption, { key: projectKey })}
        tabIndex={-1}
        data-testid="timeline"
        data-zoom={zoom}
      >
        <div style={{ width: left + width, minWidth: "100%" }}>
          <div className="bg-muted sticky top-0 z-20 flex border-b" style={{ height: HEADER }}>
            <div
              className="bg-muted sticky left-0 z-10 flex shrink-0 flex-col justify-between border-r px-3 py-1.5 text-xs"
              style={{ width: left }}
            >
              <span className="text-muted-foreground truncate">{monthLabel}</span>
              <span className="font-medium">{it.timeline.issueColumn}</span>
            </div>
            <svg width={width} height={HEADER} className="shrink-0 select-none" aria-hidden="true">
              {header.major.map((tick) => (
                <g key={`M${tick.start}`} transform={`translate(${x(tick.start)},0)`}>
                  <line y2={HEADER} className="stroke-border" />
                  {tick.days * px > 70 ? (
                    <text x={6} y={16} className="fill-foreground text-[11px] font-medium">
                      {majorLabel(tick)}
                    </text>
                  ) : null}
                </g>
              ))}
              <line x2={width} y1={HEADER / 2} y2={HEADER / 2} className="stroke-border" />
              {header.minor.map((tick) => (
                <g key={`m${tick.start}`} transform={`translate(${x(tick.start)},${HEADER / 2})`}>
                  <line y2={HEADER / 2} className="stroke-border" />
                  {tick.days * px >= 30 ? (
                    <text
                      x={(tick.days * px) / 2}
                      y={16}
                      textAnchor="middle"
                      className={cn(
                        "text-[11px]",
                        tick.unit === "day" && tick.start === today
                          ? "fill-primary font-semibold"
                          : tick.unit === "day" && isWeekend(tick.start)
                            ? "fill-muted-foreground/60"
                            : "fill-muted-foreground",
                      )}
                    >
                      {tickLabel(tick)}
                    </text>
                  ) : null}
                </g>
              ))}
              <rect x={x(today) + px / 2 - 3} y={HEADER - 6} width={6} height={6} rx={3} className="fill-primary" />
            </svg>
          </div>

          <div className="relative flex" style={{ height }}>
            <div className="bg-background sticky left-0 z-10 shrink-0 border-r" style={{ width: left }}>
              {visibleRows.map((index) => (
                <div
                  key={rowKey(rows[index]!)}
                  className={cn(
                    "absolute inset-x-0 flex items-center gap-1.5 border-b pr-2 text-sm",
                    rows[index]!.kind === "group" || rows[index]!.kind === "section" ? "bg-muted/50" : "bg-background",
                  )}
                  style={{ top: index * ROW, height: ROW }}
                >
                  <LeftCell
                    row={rows[index]!}
                    projectKey={projectKey}
                    mobile={mobile}
                    blocked={blocked}
                    onToggle={toggle}
                    onOpen={open}
                    plan={
                      canEdit
                        ? {
                            start: (e, issue) => startDrag(e, issue, null, "plan"),
                            move: moveDrag,
                            end: endDrag,
                            today: (issue) => commit(issue, dropDates(today, issue.planned_days)),
                          }
                        : null
                    }
                  />
                </div>
              ))}
            </div>

            <svg
              ref={svgRef}
              width={width}
              height={height}
              className="shrink-0 select-none"
              role="group"
              aria-label={t(it.timeline.caption, { key: projectKey })}
              aria-describedby={canEdit ? `${markerId}-hint` : undefined}
            >
              <defs>
                <marker
                  id={markerId}
                  viewBox="0 0 8 8"
                  refX="7"
                  refY="4"
                  markerWidth="7"
                  markerHeight="7"
                  orient="auto"
                >
                  <path d="M0,0 L8,4 L0,8 z" className="fill-muted-foreground" />
                </marker>
              </defs>
              {canEdit ? <desc id={`${markerId}-hint`}>{it.timeline.barHint}</desc> : null}

              {/* Backgrounds: group rows, weekends, grid. */}
              {visibleRows.map((index) =>
                rows[index]!.kind === "group" || rows[index]!.kind === "section" ? (
                  <rect key={`bg${index}`} y={index * ROW} width={width} height={ROW} className="fill-muted/50" />
                ) : null,
              )}
              {showWeekends
                ? weekendRuns(visible).map((run) => (
                    <rect
                      key={`we${run.start}`}
                      x={x(run.start)}
                      width={run.days * px}
                      height={height}
                      className="fill-muted/40"
                    />
                  ))
                : null}
              {header.minor.map((tick) => (
                <line
                  key={`g${tick.start}`}
                  x1={x(tick.start)}
                  x2={x(tick.start)}
                  y2={height}
                  className="stroke-border/60"
                />
              ))}
              {visibleRows.map((index) => (
                <line
                  key={`h${index}`}
                  x2={width}
                  y1={(index + 1) * ROW}
                  y2={(index + 1) * ROW}
                  className="stroke-border/60"
                />
              ))}
              <line
                x1={x(today) + px / 2}
                x2={x(today) + px / 2}
                y2={height}
                className="stroke-primary"
                strokeWidth={1.5}
                data-testid="timeline-today"
              >
                <title>{it.timeline.today}</title>
              </line>

              {/* `blocks` arrows: from the end of the blocker to the start of the blocked issue. */}
              {arrows
                .filter(
                  (a) =>
                    Math.max(a.from.index, a.to.index) >= firstRow && Math.min(a.from.index, a.to.index) <= lastRow,
                )
                .map((a) => {
                  const from = preview?.id === a.fromId ? preview.span : a.from.span;
                  const to = preview?.id === a.toId ? preview.span : a.to.span;
                  const x1 = x(from.end + 1);
                  const y1 = a.from.index * ROW + ROW / 2;
                  const x2 = x(to.start);
                  const y2 = a.to.index * ROW + ROW / 2;
                  const d =
                    x2 >= x1 + 16
                      ? `M${x1},${y1} H${x1 + 8} V${y2} H${x2 - 1}`
                      : `M${x1},${y1} H${x1 + 8} V${y1 + (y2 > y1 ? ROW / 2 : -ROW / 2)} H${x2 - 10} V${y2} H${x2 - 1}`;
                  return (
                    <path
                      key={a.id}
                      d={d}
                      fill="none"
                      className="stroke-muted-foreground"
                      strokeWidth={1.25}
                      markerEnd={`url(#${markerId})`}
                    >
                      <title>
                        {t(it.timeline.blocks, {
                          from: data.byId.has(a.fromId) ? keyOf(data.byId.get(a.fromId)!) : "",
                          to: data.byId.has(a.toId) ? keyOf(data.byId.get(a.toId)!) : "",
                        })}
                      </title>
                    </path>
                  );
                })}

              {/* Bars. */}
              {visibleRows.map((index) => {
                const row = rows[index]!;
                const y = index * ROW;
                if (row.kind === "issue" || (row.kind === "group" && row.epic && row.span && row.ownDates)) {
                  const issue = row.kind === "issue" ? row.issue : row.epic!;
                  const span = spanFor(issue, row.span!);
                  const rect = barRect(span.start, span.end, range.start, px);
                  const canDrag = editable(issue);
                  const progress = Math.max(0, Math.min(100, issue.computed_progress));
                  return (
                    <g
                      key={issue.id}
                      transform={`translate(${rect.x},${y + BAR_Y})`}
                      className={cn(
                        "group outline-none",
                        canDrag ? "cursor-grab active:cursor-grabbing" : "cursor-pointer",
                      )}
                      role="button"
                      tabIndex={0}
                      data-testid="timeline-bar"
                      data-issue={keyOf(issue)}
                      data-start={isoOf(span.start)}
                      data-due={isoOf(span.end)}
                      aria-label={t(it.timeline.bar, {
                        key: keyOf(issue),
                        title: issue.title,
                        start: formatDate(isoOf(span.start)),
                        due: formatDate(isoOf(span.end)),
                        progress,
                      })}
                      onClick={() => onBarClick(issue)}
                      onKeyDown={(e) => onBarKeyDown(e, issue, span)}
                      onPointerDown={(e) => startDrag(e, issue, row.span!, "move")}
                      onPointerMove={moveDrag}
                      onPointerUp={(e) => endDrag(e, issue)}
                      onPointerCancel={(e) => endDrag(e, issue, true)}
                    >
                      <rect width={rect.width} height={BAR} rx={4} fill={RISK_COLOR[issue.risk]} opacity={0.3} />
                      <rect width={(rect.width * progress) / 100} height={BAR} rx={4} fill={RISK_COLOR[issue.risk]} />
                      <rect
                        x={-2}
                        y={-2}
                        width={rect.width + 4}
                        height={BAR + 4}
                        rx={6}
                        fill="none"
                        strokeWidth={2}
                        className="stroke-ring opacity-0 group-focus-visible:opacity-100"
                      />
                      {canDrag && rect.width >= HANDLE * 3 ? (
                        <>
                          <rect
                            width={HANDLE}
                            height={BAR}
                            fill="transparent"
                            className="cursor-ew-resize"
                            onPointerDown={(e) => startDrag(e, issue, row.span!, "resize-start")}
                          >
                            <title>{it.timeline.resizeStart}</title>
                          </rect>
                          <rect
                            x={rect.width - HANDLE}
                            width={HANDLE}
                            height={BAR}
                            fill="transparent"
                            className="cursor-ew-resize"
                            data-testid="timeline-resize-end"
                            onPointerDown={(e) => startDrag(e, issue, row.span!, "resize-end")}
                          >
                            <title>{it.timeline.resizeEnd}</title>
                          </rect>
                        </>
                      ) : null}
                      {px >= PX_PER_DAY.week ? (
                        <text
                          x={rect.width + 6}
                          y={BAR / 2 + 4}
                          className="fill-muted-foreground pointer-events-none text-[11px]"
                        >
                          {preview?.id === issue.id
                            ? `${formatDate(isoOf(span.start))} – ${formatDate(isoOf(span.end))}`
                            : `${progress}%`}
                        </text>
                      ) : null}
                    </g>
                  );
                }
                if (row.kind === "group" && row.epic && row.span) {
                  // Summary bar of an epic without own dates: spans its planned tasks, not draggable.
                  const rect = barRect(row.span.start, row.span.end, range.start, px);
                  const epic = row.epic;
                  return (
                    <g
                      key={epic.id}
                      transform={`translate(${rect.x},${y + ROW / 2 - 4})`}
                      className="group cursor-pointer outline-none"
                      role="button"
                      tabIndex={0}
                      data-testid="timeline-summary"
                      aria-label={t(it.timeline.summary, {
                        key: keyOf(epic),
                        title: epic.title,
                        start: formatDate(isoOf(row.span.start)),
                        due: formatDate(isoOf(row.span.end)),
                        progress: epic.computed_progress,
                      })}
                      onClick={() => open(epic)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          open(epic);
                        }
                      }}
                    >
                      <rect width={rect.width} height={8} rx={2} className="fill-foreground/25" />
                      <rect
                        width={(rect.width * epic.computed_progress) / 100}
                        height={8}
                        rx={2}
                        className="fill-foreground/60"
                      />
                      <rect
                        x={-2}
                        y={-2}
                        width={rect.width + 4}
                        height={12}
                        rx={4}
                        fill="none"
                        strokeWidth={2}
                        className="stroke-ring opacity-0 group-focus-visible:opacity-100"
                      />
                    </g>
                  );
                }
                if (row.kind === "unplanned" && preview?.id === row.issue.id) {
                  const rect = barRect(preview.span.start, preview.span.end, range.start, px);
                  return (
                    <g
                      key={row.issue.id}
                      transform={`translate(${rect.x},${y + BAR_Y})`}
                      className="pointer-events-none"
                    >
                      <rect
                        width={rect.width}
                        height={BAR}
                        rx={4}
                        fill={RISK_COLOR[row.issue.risk]}
                        opacity={0.35}
                        strokeDasharray="4 3"
                        stroke={RISK_COLOR[row.issue.risk]}
                      />
                      <text x={rect.width + 6} y={BAR / 2 + 4} className="fill-muted-foreground text-[11px]">
                        {`${formatDate(isoOf(preview.span.start))} – ${formatDate(isoOf(preview.span.end))}`}
                      </text>
                    </g>
                  );
                }
                return null;
              })}
            </svg>
          </div>
        </div>

        {!data.isLoading && rows.length === 0 ? (
          <p className="text-muted-foreground sticky left-0 p-10 text-center text-sm">
            {data.issues.length === 0 ? it.table.emptyProject : it.table.empty}
          </p>
        ) : null}
        {data.isLoading ? (
          <p className="text-muted-foreground sticky left-0 p-10 text-center text-sm">{it.timeline.loading}</p>
        ) : null}
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <span aria-live="polite">{t(it.timeline.count, { planned: plannedCount, unplanned: unplannedCount })}</span>
        <span className="flex items-center gap-2">
          {it.timeline.legend}
          {ISSUE_RISKS.map((risk) => (
            <span key={risk} className="flex items-center gap-1">
              <RiskDot risk={risk} />
              {it.issue.risks[risk]}
            </span>
          ))}
        </span>
        {mobile ? <span>{it.timeline.readOnly}</span> : null}
      </div>
    </div>
  );
}

const rowKey = (row: TimelineRow) =>
  row.kind === "group" ? `g-${row.id}` : row.kind === "section" ? `s-${row.id}` : row.issue.id;

/** Consecutive weekend days merged into one rectangle each. */
function weekendRuns(range: Range): { start: number; days: number }[] {
  const out: { start: number; days: number }[] = [];
  for (let day = range.start; day <= range.end; day++) {
    if (!isWeekend(day)) continue;
    const last = out.at(-1);
    if (last && last.start + last.days === day) last.days++;
    else out.push({ start: day, days: 1 });
  }
  return out;
}

type PlanHandlers = {
  start: (e: React.PointerEvent, issue: IssueRow) => void;
  move: (e: React.PointerEvent) => void;
  end: (e: React.PointerEvent, issue: IssueRow, cancelled?: boolean) => void;
  today: (issue: IssueRow) => void;
};

function LeftCell({
  row,
  projectKey,
  mobile,
  blocked,
  onToggle,
  onOpen,
  plan,
}: {
  row: TimelineRow;
  projectKey: string;
  mobile: boolean;
  blocked: ReadonlySet<string>;
  onToggle: (id: string) => void;
  onOpen: (issue: IssueRow) => void;
  plan: PlanHandlers | null;
}) {
  if (row.kind === "group" || row.kind === "section") {
    const name =
      row.kind === "section"
        ? it.timeline.unplanned
        : row.epic
          ? `${projectKey}-${row.epic.number} ${row.epic.title}`
          : it.timeline.noEpic;
    const epic = row.kind === "group" ? row.epic : null;
    return (
      <>
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-1 shrink-0"
          aria-expanded={!row.collapsed}
          aria-label={t(row.collapsed ? it.table.expandGroup : it.table.collapseGroup, { name })}
          onClick={() => onToggle(row.id)}
        >
          {row.collapsed ? <ChevronRight /> : <ChevronDown />}
        </Button>
        {epic ? (
          <button
            type="button"
            className="focus-visible:ring-ring flex min-w-0 items-center gap-1.5 rounded font-medium outline-none hover:underline focus-visible:ring-2"
            onClick={() => onOpen(epic)}
          >
            <IssueTypeIcon type="epic" />
            {mobile ? null : (
              <span className="text-muted-foreground font-mono text-xs">
                {projectKey}-{epic.number}
              </span>
            )}
            <span className="truncate">{epic.title}</span>
          </button>
        ) : (
          <span className="truncate font-medium" title={row.kind === "section" ? it.timeline.unplannedHint : undefined}>
            {row.kind === "section" ? it.timeline.unplanned : it.timeline.noEpic}
          </span>
        )}
        <span className="text-muted-foreground ml-auto shrink-0 text-xs tabular-nums">{row.count}</span>
      </>
    );
  }

  const issue = row.issue;
  const key = `${projectKey}-${issue.number}`;
  const canPlan = row.kind === "unplanned" && plan && !issue.archived_at;
  return (
    <>
      <span
        aria-hidden="true"
        className="shrink-0"
        style={{ width: row.kind === "issue" && row.depth === 2 ? 32 : 12 }}
      />
      {canPlan ? (
        <button
          type="button"
          className="text-muted-foreground hover:text-foreground focus-visible:ring-ring -ml-2 shrink-0 cursor-grab touch-none rounded outline-none focus-visible:ring-2 active:cursor-grabbing"
          aria-label={t(it.timeline.plan, { key })}
          title={it.timeline.unplannedHint}
          data-testid="timeline-plan"
          onPointerDown={(e) => plan.start(e, issue)}
          onPointerMove={plan.move}
          onPointerUp={(e) => plan.end(e, issue)}
          onPointerCancel={(e) => plan.end(e, issue, true)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              plan.today(issue);
            }
          }}
        >
          <GripVertical className="size-4" />
        </button>
      ) : null}
      <IssueTypeIcon type={issue.type} />
      <button
        type="button"
        className="focus-visible:ring-ring flex min-w-0 items-center gap-1.5 rounded text-left outline-none hover:underline focus-visible:ring-2"
        onClick={() => onOpen(issue)}
      >
        {mobile ? null : <span className="text-muted-foreground shrink-0 font-mono text-xs">{key}</span>}
        <span className={cn("truncate", issue.archived_at && "text-muted-foreground line-through")}>{issue.title}</span>
      </button>
      {blocked.has(issue.id) ? (
        <Lock aria-label={it.issue.blocked} className="text-destructive ml-auto size-3.5 shrink-0" />
      ) : null}
    </>
  );
}
