"use client";

/**
 * Calendar view (CLAUDE.md §5.2): month and week, issues on their due date,
 * drag to another day to change it, click on a day to create an issue due
 * then. Weeks start on Monday. Week list only below 768px.
 */
import { useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApp } from "@/components/app-shell/app-context";
import { canWrite } from "@/features/auth/permissions";
import { RISK_COLOR, UserAvatar } from "@/features/issues/components/bits";
import { useCreateIssueWith, useUpdateIssueNow } from "@/features/issues/hooks";
import type { IssueRow } from "@/features/issues/model";
import { dayOf, isoOf, localDay, partsOf } from "@/features/timeline/geometry";
import { FilterBar } from "@/features/views/components/filter-bar";
import { SavedViewsMenu } from "@/features/views/components/saved-views-menu";
import { useProjectData, type ProjectData } from "@/features/views/use-project-data";
import { useViewState } from "@/features/views/use-view-state";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDate } from "@/lib/dates";
import { useIsMobile } from "@/lib/use-is-mobile";
import { cn } from "@/lib/utils";
import {
  byDueDate,
  CALENDAR_MODES,
  monthGrid,
  sameMonth,
  shiftMonth,
  stepCursor,
  weekOf,
  type CalendarMode,
} from "../grid";

/** Chips shown in a month cell before "+N altre". */
const MONTH_CHIPS = 3;

const fmt = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("it-IT", { ...options, timeZone: "UTC" });
const MONTH_YEAR = fmt({ month: "long", year: "numeric" });
const MONTH = fmt({ month: "long" });
const WEEKDAY = fmt({ weekday: "short" });
const DAY_LONG = fmt({ weekday: "long", day: "numeric", month: "long" });
const DAY_MONTH = fmt({ day: "numeric", month: "short" });
const asDate = (day: number) => new Date(day * 86_400_000);
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

type ChipContext = {
  projectKey: string;
  data: ProjectData;
  canEdit: boolean;
  onOpen: (issue: IssueRow) => void;
  onShift: (issue: IssueRow, days: number) => void;
};

export function CalendarView({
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
  const mobile = useIsMobile();
  const canEdit = canWrite(member.role);
  const updateNow = useUpdateIssueNow();
  const createWith = useCreateIssueWith();
  // A stable id keeps dnd-kit's aria-describedby identical on server and client.
  const dndId = useId();

  const mode: CalendarMode = mobile || state.param("cal") === "week" ? "week" : "month";
  const today = useMemo(() => localDay(), []);
  // The month on screen is not part of the saved view: it always opens on today.
  const [cursor, setCursor] = useState(today);
  const weeks = mode === "month" ? monthGrid(cursor) : [weekOf(cursor)];
  const due = useMemo(() => byDueDate(data.filtered), [data.filtered]);
  const withoutDue = data.filtered.filter((i) => !i.due_date).length;

  const [active, setActive] = useState<string | null>(null);
  const [createFor, setCreateFor] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const justDragged = useRef(false);

  const keyOf = (issue: IssueRow) => `${projectKey}-${issue.number}`;
  const open = (issue: IssueRow) => {
    if (justDragged.current) return;
    router.push(`/p/${projectKey}/issues/${keyOf(issue)}`, { scroll: false });
  };
  const setDue = (issue: IssueRow, iso: string) => {
    if (iso !== issue.due_date) updateNow(issue.id, { due_date: iso });
  };
  const shift = (issue: IssueRow, days: number) => {
    const current = dayOf(issue.due_date);
    if (current !== null) setDue(issue, isoOf(current + days));
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );
  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    const issue = data.byId.get(String(a.id));
    if (issue && over) setDue(issue, String(over.id));
    setActive(null);
    setTimeout(() => (justDragged.current = false), 0);
  };

  const context: ChipContext = { projectKey, data, canEdit, onOpen: open, onShift: shift };
  const activeIssue = active ? data.byId.get(active) : undefined;
  const heading =
    mode === "month"
      ? capitalise(MONTH_YEAR.format(asDate(cursor)))
      : t(it.calendar.weekOf, { date: DAY_MONTH.format(asDate(weeks[0]![0]!)) });
  const { year, month } = partsOf(cursor);
  const years = Array.from({ length: 9 }, (_, i) => partsOf(today).year - 4 + i);
  if (!years.includes(year)) years.push(year);

  const dayCell = (day: number, compact: boolean) => {
    const iso = isoOf(day);
    return (
      <DayCell
        key={day}
        iso={iso}
        day={day}
        issues={due.get(iso) ?? []}
        isToday={day === today}
        outside={mode === "month" && !sameMonth(day, cursor)}
        limit={compact ? MONTH_CHIPS : Infinity}
        list={mobile}
        context={context}
        onCreate={canEdit ? () => (setTitle(""), setCreateFor(iso)) : null}
      />
    );
  };

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        filters={state.filters}
        onChange={state.setFilters}
        options={{ statuses: data.statuses, members: data.members, labels: data.labels, epics: data.epics }}
      >
        {mobile ? null : (
          <Select value={mode} onValueChange={(v) => state.setParams({ cal: v === "week" ? "week" : null })}>
            <SelectTrigger size="sm" aria-label={it.calendar.mode}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CALENDAR_MODES.map((m) => (
                <SelectItem key={m} value={m}>
                  {it.calendar.modes[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <SavedViewsMenu projectId={projectId} state={state} kind="calendar" />
      </FilterBar>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={it.calendar.previous[mode]}
          title={it.calendar.previous[mode]}
          onClick={() => setCursor((c) => stepCursor(c, mode, -1))}
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="outline"
          size="icon-sm"
          aria-label={it.calendar.next[mode]}
          title={it.calendar.next[mode]}
          onClick={() => setCursor((c) => stepCursor(c, mode, 1))}
        >
          <ChevronRight />
        </Button>
        <Button variant="outline" size="sm" onClick={() => setCursor(today)}>
          {it.calendar.today}
        </Button>
        <h2 className="mx-1 text-base font-semibold" aria-live="polite" data-testid="calendar-heading">
          {heading}
        </h2>
        <div className="ml-auto flex items-center gap-2">
          <Select value={String(month)} onValueChange={(v) => setCursor(shiftMonth(cursor, Number(v) - month))}>
            <SelectTrigger size="sm" aria-label={it.calendar.month} className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {Array.from({ length: 12 }, (_, m) => (
                <SelectItem key={m} value={String(m)}>
                  {capitalise(MONTH.format(new Date(Date.UTC(2026, m, 1))))}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={String(year)} onValueChange={(v) => setCursor(shiftMonth(cursor, (Number(v) - year) * 12))}>
            <SelectTrigger size="sm" aria-label={it.calendar.year} className="w-24">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {years
                .sort((a, b) => a - b)
                .map((y) => (
                  <SelectItem key={y} value={String(y)}>
                    {y}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={({ active: a }) => {
          justDragged.current = true;
          setActive(String(a.id));
        }}
        onDragEnd={onDragEnd}
        onDragCancel={() => {
          setActive(null);
          setTimeout(() => (justDragged.current = false), 0);
        }}
        accessibility={{ screenReaderInstructions: { draggable: it.calendar.chipHint } }}
      >
        {mobile ? (
          <div
            className="flex flex-col gap-2"
            role="region"
            aria-label={t(it.calendar.caption, { key: projectKey })}
            data-testid="calendar"
            data-mode="week"
          >
            {weeks[0]!.map((day) => dayCell(day, false))}
          </div>
        ) : (
          <div
            className="overflow-hidden rounded-lg border"
            role="region"
            aria-label={t(it.calendar.caption, { key: projectKey })}
            data-testid="calendar"
            data-mode={mode}
          >
            <div className="bg-muted grid grid-cols-7 border-b text-xs font-medium">
              {weeks[0]!.map((day) => (
                <div key={day} className="px-2 py-1.5 text-center">
                  {capitalise(WEEKDAY.format(asDate(day)))}
                </div>
              ))}
            </div>
            {weeks.map((week) => (
              <div key={week[0]} className="grid grid-cols-7 border-b last:border-b-0">
                {week.map((day) => dayCell(day, mode === "month"))}
              </div>
            ))}
          </div>
        )}
        <DragOverlay>
          {activeIssue ? (
            <div className="w-48 shadow-lg">
              <ChipBody issue={activeIssue} context={context} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {withoutDue > 0 ? (
        <p className="text-muted-foreground text-xs">{t(it.calendar.noDue, { n: withoutDue })}</p>
      ) : null}

      <Dialog open={createFor !== null} onOpenChange={(o) => !o && setCreateFor(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{it.calendar.createTitle}</DialogTitle>
            <DialogDescription>
              {t(it.calendar.createDescription, { date: createFor ? formatDate(createFor) : "" })}
            </DialogDescription>
          </DialogHeader>
          <form
            id="calendar-create"
            className="flex flex-col gap-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!title.trim() || !createFor) return;
              createWith.mutate({
                input: { project_id: projectId, title: title.trim(), type: "task" },
                patch: { due_date: createFor },
              });
              setCreateFor(null);
            }}
          >
            <Label htmlFor="calendar-create-title">{it.quickCreate.titleLabel}</Label>
            <Input
              id="calendar-create-title"
              autoFocus
              value={title}
              maxLength={500}
              placeholder={it.quickCreate.titlePlaceholder}
              onChange={(e) => setTitle(e.target.value)}
            />
          </form>
          <DialogFooter>
            <Button type="submit" form="calendar-create" disabled={!title.trim()}>
              {it.quickCreate.submit}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function DayCell({
  iso,
  day,
  issues,
  isToday,
  outside,
  limit,
  list,
  context,
  onCreate,
}: {
  iso: string;
  day: number;
  issues: IssueRow[];
  isToday: boolean;
  /** Day of the previous or next month in the month grid. */
  outside: boolean;
  limit: number;
  /** Mobile week list: one row per day. */
  list: boolean;
  context: ChipContext;
  onCreate: (() => void) | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: iso });
  const shown = issues.slice(0, limit);
  const hidden = issues.length - shown.length;
  const label = capitalise(DAY_LONG.format(asDate(day)));

  return (
    <div
      ref={setNodeRef}
      role="group"
      aria-label={t(it.calendar.day, { date: label, n: issues.length })}
      aria-current={isToday ? "date" : undefined}
      data-testid="calendar-day"
      data-date={iso}
      className={cn(
        "group/day flex min-w-0 flex-col gap-1 p-1.5",
        list ? "rounded-lg border" : "min-h-28 border-r last:border-r-0",
        !list && limit === Infinity && "min-h-96",
        outside && "bg-muted/30",
        isToday && "bg-primary/5",
        isOver && "ring-primary ring-2 ring-inset",
        onCreate && "cursor-pointer",
      )}
      onClick={(e) => {
        // Only a click on the empty part of the day creates an issue.
        if (e.target === e.currentTarget) onCreate?.();
      }}
    >
      <div className="pointer-events-none flex items-center justify-between">
        <span
          className={cn(
            "flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs tabular-nums",
            isToday ? "bg-primary text-primary-foreground font-semibold" : outside ? "text-muted-foreground" : "",
          )}
        >
          {list ? label : partsOf(day).date}
        </span>
        {onCreate ? (
          <Button
            variant="ghost"
            size="icon-xs"
            className="pointer-events-auto opacity-0 group-hover/day:opacity-100 focus-visible:opacity-100"
            aria-label={t(it.calendar.create, { date: formatDate(iso) })}
            title={t(it.calendar.create, { date: formatDate(iso) })}
            onClick={(e) => {
              e.stopPropagation();
              onCreate();
            }}
          >
            <Plus />
          </Button>
        ) : null}
      </div>
      {shown.map((issue) => (
        <Chip key={issue.id} issue={issue} context={context} />
      ))}
      {hidden > 0 ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground focus-visible:ring-ring rounded px-1 text-left text-xs outline-none focus-visible:ring-2"
              onClick={(e) => e.stopPropagation()}
            >
              {t(it.calendar.more, { n: hidden })}
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="flex w-64 flex-col gap-1 p-2" onClick={(e) => e.stopPropagation()}>
            <p className="px-1 pb-1 text-xs font-medium">{t(it.calendar.moreTitle, { date: formatDate(iso) })}</p>
            {issues.map((issue) => (
              <button
                key={issue.id}
                type="button"
                className="focus-visible:ring-ring rounded text-left outline-none focus-visible:ring-2"
                onClick={() => context.onOpen(issue)}
              >
                <ChipBody issue={issue} context={context} />
              </button>
            ))}
          </PopoverContent>
        </Popover>
      ) : null}
      {list && issues.length === 0 ? <p className="text-muted-foreground px-1 text-xs">{it.calendar.empty}</p> : null}
    </div>
  );
}

function Chip({ issue, context }: { issue: IssueRow; context: ChipContext }) {
  const draggable = useDraggable({ id: issue.id, disabled: !context.canEdit || Boolean(issue.archived_at) });
  const key = `${context.projectKey}-${issue.number}`;
  const { onKeyDown, ...listeners } = draggable.listeners ?? {};
  return (
    <div
      ref={draggable.setNodeRef}
      {...draggable.attributes}
      {...listeners}
      aria-roledescription={undefined}
      aria-label={t(it.calendar.chip, { key, title: issue.title })}
      data-testid="calendar-chip"
      data-issue={key}
      className={cn(
        "focus-visible:ring-ring cursor-pointer rounded outline-none select-none focus-visible:ring-2",
        draggable.isDragging && "opacity-40",
      )}
      onClick={(e) => {
        e.stopPropagation();
        context.onOpen(issue);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          return context.onOpen(issue);
        }
        const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
        if (e.altKey && step && context.canEdit && !issue.archived_at) {
          e.preventDefault();
          return context.onShift(issue, step);
        }
        (onKeyDown as React.KeyboardEventHandler | undefined)?.(e);
      }}
    >
      <ChipBody issue={issue} context={context} />
    </div>
  );
}

function ChipBody({ issue, context }: { issue: IssueRow; context: ChipContext }) {
  const { data, projectKey } = context;
  const done = data.statusById.get(issue.status_id)?.category === "done";
  const first = issue.assignee_ids.map((id) => data.memberById.get(id)).find((m) => m !== undefined);
  return (
    <span
      className={cn(
        "bg-card flex items-center gap-1.5 rounded border border-l-4 px-1.5 py-1 text-xs",
        done && "opacity-60",
      )}
      style={{ borderLeftColor: RISK_COLOR[issue.risk] }}
      title={`${projectKey}-${issue.number} ${issue.title} · ${it.issue.fields.risk}: ${it.issue.risks[issue.risk]}`}
    >
      <span className="text-muted-foreground shrink-0 font-mono text-[10px]">
        {projectKey}-{issue.number}
      </span>
      <span className={cn("min-w-0 flex-1 truncate font-medium", done && "line-through")}>{issue.title}</span>
      {first ? <UserAvatar user={first} className="size-4 shrink-0" /> : null}
      {issue.assignee_ids.length > 1 ? (
        <span className="text-muted-foreground shrink-0 text-[10px]">+{issue.assignee_ids.length - 1}</span>
      ) : null}
    </span>
  );
}
