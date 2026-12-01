"use client";

/**
 * Kanban view (CLAUDE.md §5.2): columns per status or per another field,
 * drag & drop between columns and inside a column (rank), optional swimlanes
 * per epic, collapsible columns, inline creation. One column at a time with
 * swipe below 768px.
 */
import { memo, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardCode,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useVirtualizer } from "@tanstack/react-virtual";
import { CalendarDays, ChevronDown, ChevronRight, ChevronsLeftRight, ChevronsRightLeft, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useApp } from "@/components/app-shell/app-context";
import { canWrite } from "@/features/auth/permissions";
import { IssueTypeIcon, PriorityIcon, RISK_COLOR, StatusDot, UserAvatar } from "@/features/issues/components/bits";
import { useCreateIssueWith } from "@/features/issues/hooks";
import type { IssueRow } from "@/features/issues/model";
import { blockedIssueIds } from "@/features/issues/queries";
import { FilterBar } from "@/features/views/components/filter-bar";
import { SavedViewsMenu } from "@/features/views/components/saved-views-menu";
import { epicOf } from "@/features/views/filters";
import { useProjectData, useProjectLinks, type ProjectData } from "@/features/views/use-project-data";
import { useViewState } from "@/features/views/use-view-state";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDate, isOverdue } from "@/lib/dates";
import { initials } from "@/features/auth/initials";
import { useIsMobile } from "@/lib/use-is-mobile";
import { useStableCallback } from "@/lib/use-stable-callback";
import { cn } from "@/lib/utils";
import {
  adjacentColumn,
  BOARD_GROUPS,
  buildLayout,
  cardToken,
  columnIds,
  containerColumn,
  containerId,
  containerLane,
  createPatch,
  findContainer,
  isBoardGroup,
  movePatch,
  moveToken,
  neighbours,
  NONE,
  rankBetween,
  tokenContainer,
  tokenIssue,
  type BoardGroup,
  type Layout,
} from "../grouping";
import { useMoveCard } from "../use-move-card";
import { EMPTY } from "@/lib/empty";

/** Columns with more cards than this are virtualised. */
const VIRTUAL_THRESHOLD = 100;

type ColumnDef = { id: string; name: string; icon: React.ReactNode };

function columnDefs(group: BoardGroup, data: ProjectData): ColumnDef[] {
  const none: ColumnDef = { id: NONE, name: it.board.none[group], icon: <StatusDot color="#94a3b8" /> };
  const ids = columnIds(group, data);
  switch (group) {
    case "status":
      return data.statuses.map((s) => ({ id: s.id, name: s.name, icon: <StatusDot color={s.color} /> }));
    case "assignee":
      return ids.map((id) => {
        const m = data.memberById.get(id);
        return m ? { id, name: m.display_name, icon: <UserAvatar user={m} className="size-5" /> } : none;
      });
    case "label":
      return ids.map((id) => {
        const l = data.labelById.get(id);
        return l ? { id, name: l.name, icon: <StatusDot color={l.color} /> } : none;
      });
    case "epic":
      return ids.map((id) => {
        const e = data.epics.find((x) => x.id === id);
        return e ? { id, name: `${e.key} ${e.title}`, icon: <IssueTypeIcon type="epic" /> } : none;
      });
    case "priority":
      return ids.map((id) => ({
        id,
        name: it.issue.priorities[id as keyof typeof it.issue.priorities],
        icon: <PriorityIcon priority={id as IssueRow["priority"]} />,
      }));
    case "risk":
      return ids.map((id) => ({
        id,
        name: it.issue.risks[id as keyof typeof it.issue.risks],
        icon: <StatusDot color={RISK_COLOR[id as IssueRow["risk"]]} />,
      }));
  }
}

type CardContext = {
  projectKey: string;
  data: ProjectData;
  blocked: ReadonlySet<string>;
  canEdit: boolean;
  onOpen: (issue: IssueRow) => void;
  onKeyMove: (token: string, direction: 1 | -1) => void;
};

export function BoardView({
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
  const mobile = useIsMobile();
  const canEdit = canWrite(member.role);
  const moveCard = useMoveCard();
  // A stable id keeps dnd-kit's aria-describedby identical on server and client.
  const dndId = useId();
  const createWith = useCreateIssueWith();

  const groupParam = state.param("by");
  const group: BoardGroup = isBoardGroup(groupParam) ? groupParam : "status";
  const lanesOn = state.param("lanes") === "1" && group !== "epic" && !mobile;

  const defs = useMemo(() => columnDefs(group, data), [group, data]);
  const columns = useMemo(() => defs.map((d) => d.id), [defs]);
  const defById = useMemo(() => new Map(defs.map((d) => [d.id, d])), [defs]);
  const blocked = useMemo(() => blockedIssueIds(links), [links]);

  // Epics are the columns or the lanes when grouping by epic: they are not cards then.
  const cards = useMemo(
    () => data.filtered.filter((i) => !(i.type === "epic" && (group === "epic" || lanesOn))),
    [data.filtered, group, lanesOn],
  );
  const lanes = useMemo(() => {
    if (!lanesOn) return null;
    const used = new Set(cards.map((i) => epicOf(i, data.byId) ?? NONE));
    return [...data.epics.filter((e) => used.has(e.id)).map((e) => e.id), ...(used.has(NONE) ? [NONE] : [])];
  }, [lanesOn, cards, data.epics, data.byId]);
  const computed = useMemo(
    () => buildLayout(cards, group, columns, data.byId, lanes),
    [cards, group, columns, data.byId, lanes],
  );

  const [dragLayout, setDragLayout] = useState<Layout | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const layout = dragLayout ?? computed;
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [collapsedLanes, setCollapsedLanes] = useState<ReadonlySet<string>>(new Set());
  const [announcement, setAnnouncement] = useState("");

  const keyOf = (issue: IssueRow) => `${projectKey}-${issue.number}`;
  const justDragged = useRef(false);
  const open = (issue: IssueRow) => {
    if (justDragged.current) return;
    router.push(`/p/${projectKey}/issues/${keyOf(issue)}`, { scroll: false });
  };

  // --- moving cards --------------------------------------------------------
  const focusAfter = useRef<string | null>(null);
  useEffect(() => {
    if (!focusAfter.current) return;
    const el = document.querySelector<HTMLElement>(`[data-card="${window.CSS.escape(focusAfter.current)}"]`);
    if (el) {
      el.focus();
      focusAfter.current = null;
    }
  }, [computed]);

  /** Saves the position of a card in a layout (the one shown at drop time). */
  const commit = (token: string, final: Layout): boolean => {
    const issue = data.byId.get(tokenIssue(token));
    const target = findContainer(final, token);
    if (!issue || !target) return false;
    const from = containerColumn(tokenContainer(token));
    const to = containerColumn(target);
    const patch = movePatch(issue, group, from, to);
    if (from !== to && !patch) {
      toast.info(it.board.notMovable);
      return false;
    }
    const around = neighbours(final, token);
    const before = neighbours(computed, token);
    if (!patch && around.beforeId === before.beforeId && around.afterId === before.afterId) return false;
    const rankOf = (id: string | null) => (id ? (data.byId.get(id)?.rank ?? null) : null);
    moveCard({ id: issue.id, patch, ...around, rank: rankBetween(rankOf(around.beforeId), rankOf(around.afterId)) });
    return true;
  };

  const onDragStart = ({ active: a }: DragStartEvent) => {
    justDragged.current = true;
    setActive(String(a.id));
    setDragLayout(computed);
  };

  const onDragOver = ({ active: a, over }: DragOverEvent) => {
    if (!over) return;
    const token = String(a.id);
    const overId = String(over.id);
    setDragLayout((previous) => {
      const current = previous ?? computed;
      const from = findContainer(current, token);
      const to = overId in current ? overId : findContainer(current, overId);
      if (!from || !to || from === to) return previous;
      // A card stays in its swimlane: only the column changes.
      if (containerLane(to) !== containerLane(tokenContainer(token))) return previous;
      const index = overId in current ? current[to]!.length : current[to]!.indexOf(overId);
      const translated = a.rect.current.translated;
      const below = !(overId in current) && translated ? translated.top > over.rect.top + over.rect.height / 2 : false;
      return moveToken(current, token, to, index + (below ? 1 : 0));
    });
  };

  const endDrag = () => {
    setActive(null);
    setDragLayout(null);
    // The click that ends a drag must not open the detail panel.
    setTimeout(() => (justDragged.current = false), 0);
  };

  const onDragEnd = ({ active: a, over }: DragEndEvent) => {
    const token = String(a.id);
    let final = dragLayout ?? computed;
    if (over) {
      const overId = String(over.id);
      const container = findContainer(final, token);
      if (container && overId !== token && !(overId in final) && findContainer(final, overId) === container) {
        const tokens = final[container]!;
        final = { ...final, [container]: arrayMove(tokens, tokens.indexOf(token), tokens.indexOf(overId)) };
      }
      commit(token, final);
    }
    endDrag();
  };

  const onKeyMove = (token: string, direction: 1 | -1) => {
    const origin = tokenContainer(token);
    const next = adjacentColumn(columns, containerColumn(origin), direction);
    const issue = data.byId.get(tokenIssue(token));
    if (!next || !issue) return;
    const target = containerId(next, containerLane(origin));
    if (commit(token, moveToken(computed, token, target, computed[target]?.length ?? 0))) {
      focusAfter.current = cardToken(issue.id, target);
      setAnnouncement(t(it.board.moved, { key: keyOf(issue), name: defById.get(next)?.name ?? "" }));
    }
  };

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
    // Space picks up and drops: Enter stays free to open the card.
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: [KeyboardCode.Space], cancel: [KeyboardCode.Esc], end: [KeyboardCode.Space] },
    }),
  );

  const nameOfToken = (id: string | number | undefined) => {
    const issue = id === undefined ? undefined : data.byId.get(tokenIssue(String(id)));
    return issue ? keyOf(issue) : "";
  };
  const nameOfTarget = (id: string | number | undefined) => {
    if (id === undefined) return "";
    const container = String(id) in layout ? String(id) : findContainer(layout, String(id));
    return container ? (defById.get(containerColumn(container))?.name ?? "") : "";
  };

  // Stable handlers and a memoised context: cards re-render only when their data changes.
  const stableOpen = useStableCallback(open);
  const stableKeyMove = useStableCallback(onKeyMove);
  const context = useMemo<CardContext>(
    () => ({ projectKey, data, blocked, canEdit, onOpen: stableOpen, onKeyMove: stableKeyMove }),
    [projectKey, data, blocked, canEdit, stableOpen, stableKeyMove],
  );
  const activeIssue = active ? data.byId.get(tokenIssue(active)) : undefined;
  const countOf = (column: string) =>
    (lanes ?? [null]).reduce((sum, lane) => sum + (layout[containerId(column, lane)]?.length ?? 0), 0);

  const toggleColumn = (id: string) =>
    setCollapsed((c) => {
      const next = new Set(c);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const create = (title: string, column: string, lane: string | null) => {
    const { status_id, parent_id, ...rest } = createPatch(group, column);
    createWith.mutate({
      input: {
        project_id: projectId,
        title,
        type: "task",
        status_id: status_id ?? null,
        parent_id: parent_id ?? (lane && lane !== NONE ? lane : null),
      },
      patch: rest,
    });
  };

  const column = (def: ColumnDef, lane: string | null, withHeader: boolean) => (
    <Column
      key={containerId(def.id, lane)}
      def={def}
      container={containerId(def.id, lane)}
      tokens={layout[containerId(def.id, lane)] ?? []}
      count={countOf(def.id)}
      collapsed={collapsed.has(def.id)}
      onToggle={() => toggleColumn(def.id)}
      withHeader={withHeader}
      scrollable={!lanes && !mobile}
      mobile={mobile}
      context={context}
      onCreate={canEdit ? (title) => create(title, def.id, lane) : null}
    />
  );

  return (
    <div className="flex flex-col gap-3">
      <FilterBar
        filters={state.filters}
        onChange={state.setFilters}
        options={{ statuses: data.statuses, members: data.members, labels: data.labels, epics: data.epics }}
      >
        <Select
          value={group}
          onValueChange={(v) =>
            state.setParams({ by: v === "status" ? null : v, ...(v === "epic" ? { lanes: null } : {}) })
          }
        >
          <SelectTrigger size="sm" aria-label={it.board.group}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {BOARD_GROUPS.map((g) => (
              <SelectItem key={g} value={g}>
                {it.board.groups[g]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {mobile ? null : (
          <Label className="flex items-center gap-2 text-sm font-normal">
            <Switch
              checked={lanesOn}
              disabled={group === "epic"}
              onCheckedChange={(on) => state.setParams({ lanes: on ? "1" : null })}
            />
            {it.board.swimlanes}
          </Label>
        )}
        <SavedViewsMenu projectId={projectId} state={state} kind="board" />
      </FilterBar>

      <DndContext
        id={dndId}
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={endDrag}
        accessibility={{
          screenReaderInstructions: { draggable: it.board.cardHint },
          announcements: {
            onDragStart: ({ active: a }) => t(it.board.dragStart, { key: nameOfToken(a.id) }),
            onDragOver: ({ active: a, over }) =>
              over ? t(it.board.dragOver, { key: nameOfToken(a.id), name: nameOfTarget(over.id) }) : undefined,
            onDragEnd: ({ active: a, over }) =>
              over ? t(it.board.dragEnd, { key: nameOfToken(a.id), name: nameOfTarget(over.id) }) : it.board.dragCancel,
            onDragCancel: () => it.board.dragCancel,
          },
        }}
      >
        {mobile ? (
          <MobileBoard defs={defs} counts={defs.map((d) => countOf(d.id))} dragging={active !== null}>
            {defs.map((def) => column(def, null, true))}
          </MobileBoard>
        ) : lanes ? (
          <div
            className="h-[calc(100dvh-16rem)] min-h-80 overflow-auto rounded-lg border"
            role="region"
            aria-label={t(it.board.caption, { key: projectKey })}
            tabIndex={-1}
            data-testid="board"
          >
            <div className="bg-muted sticky top-0 z-10 flex w-max min-w-full gap-3 border-b px-3 py-2">
              {defs.map((def) => (
                <ColumnHeader
                  key={def.id}
                  def={def}
                  count={countOf(def.id)}
                  collapsed={collapsed.has(def.id)}
                  onToggle={() => toggleColumn(def.id)}
                />
              ))}
            </div>
            {lanes.map((lane) => {
              const epic = lane === NONE ? null : data.byId.get(lane);
              const name = epic ? `${keyOf(epic)} ${epic.title}` : it.board.none.epic;
              const total = columns.reduce((sum, c) => sum + (layout[containerId(c, lane)]?.length ?? 0), 0);
              const isCollapsed = collapsedLanes.has(lane);
              return (
                <section
                  key={lane}
                  aria-label={t(it.board.lane, { name, n: total })}
                  className="w-max min-w-full border-b"
                >
                  <div className="bg-muted/50 sticky left-0 flex w-fit items-center gap-2 px-3 py-1.5 text-sm">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-expanded={!isCollapsed}
                      aria-label={t(isCollapsed ? it.table.expandGroup : it.table.collapseGroup, { name })}
                      onClick={() =>
                        setCollapsedLanes((c) => {
                          const next = new Set(c);
                          if (next.has(lane)) next.delete(lane);
                          else next.add(lane);
                          return next;
                        })
                      }
                    >
                      {isCollapsed ? <ChevronRight /> : <ChevronDown />}
                    </Button>
                    {epic ? (
                      <button
                        type="button"
                        className="focus-visible:ring-ring flex items-center gap-1.5 rounded font-medium outline-none hover:underline focus-visible:ring-2"
                        onClick={() => open(epic)}
                      >
                        <IssueTypeIcon type="epic" />
                        <span className="text-muted-foreground font-mono text-xs">{keyOf(epic)}</span>
                        {epic.title}
                      </button>
                    ) : (
                      <span className="font-medium">{name}</span>
                    )}
                    <span className="text-muted-foreground text-xs tabular-nums">{total}</span>
                  </div>
                  {isCollapsed ? null : (
                    <div className="flex gap-3 px-3 pt-1 pb-3">{defs.map((def) => column(def, lane, false))}</div>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          <div
            className="flex h-[calc(100dvh-16rem)] min-h-80 gap-3 overflow-x-auto pb-2"
            role="region"
            aria-label={t(it.board.caption, { key: projectKey })}
            tabIndex={-1}
            data-testid="board"
          >
            {defs.map((def) => column(def, null, true))}
          </div>
        )}
        <DragOverlay>
          {activeIssue ? (
            <div className="bg-card rotate-2 rounded-lg border p-2.5 shadow-lg">
              <CardBody issue={activeIssue} context={context} />
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      <p className="text-muted-foreground text-xs">
        {t(it.table.count, { shown: cards.length, total: data.issues.length })}
      </p>
      <p className="sr-only" aria-live="polite">
        {announcement}
      </p>
    </div>
  );
}

function ColumnHeader({
  def,
  count,
  collapsed,
  onToggle,
}: {
  def: ColumnDef;
  count: number;
  collapsed: boolean;
  /** Null where columns cannot be collapsed (one column at a time on mobile). */
  onToggle: (() => void) | null;
}) {
  if (collapsed && onToggle) {
    return (
      <div className="flex w-10 shrink-0 flex-col items-center gap-2">
        <Button
          variant="ghost"
          size="icon-xs"
          aria-expanded={false}
          aria-label={t(it.board.expandColumn, { name: def.name })}
          title={t(it.board.expandColumn, { name: def.name })}
          onClick={onToggle}
        >
          <ChevronsLeftRight />
        </Button>
        <span className="text-muted-foreground text-xs tabular-nums">{count}</span>
      </div>
    );
  }
  return (
    <div className="flex w-72 shrink-0 items-center gap-2 text-sm">
      {def.icon}
      <h3 className="truncate font-medium" title={def.name}>
        {def.name}
      </h3>
      <span className="text-muted-foreground text-xs tabular-nums" data-testid="board-count">
        {count}
      </span>
      {onToggle ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="ml-auto"
          aria-expanded
          aria-label={t(it.board.collapseColumn, { name: def.name })}
          title={t(it.board.collapseColumn, { name: def.name })}
          onClick={onToggle}
        >
          <ChevronsRightLeft />
        </Button>
      ) : null}
    </div>
  );
}

function Column({
  def,
  container,
  tokens,
  count,
  collapsed,
  onToggle,
  withHeader,
  scrollable,
  mobile,
  context,
  onCreate,
}: {
  def: ColumnDef;
  container: string;
  tokens: string[];
  count: number;
  collapsed: boolean;
  onToggle: () => void;
  /** False inside swimlanes: the headers are in a shared sticky row. */
  withHeader: boolean;
  /** The column scrolls on its own (no swimlanes). */
  scrollable: boolean;
  mobile: boolean;
  context: CardContext;
  onCreate: ((title: string) => void) | null;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: container });
  const scrollRef = useRef<HTMLDivElement>(null);

  if (collapsed && !mobile) {
    return (
      <section
        ref={setNodeRef}
        aria-label={t(it.board.column, { name: def.name, n: count })}
        data-testid="board-column"
        data-column={def.name}
        className={cn(
          "bg-muted/40 flex w-10 shrink-0 flex-col items-center gap-2 rounded-lg py-2",
          isOver && "ring-primary ring-2",
        )}
      >
        {withHeader ? <ColumnHeader def={def} count={count} collapsed onToggle={onToggle} /> : null}
        <span className="text-muted-foreground text-xs [writing-mode:vertical-rl]">{def.name}</span>
      </section>
    );
  }

  return (
    <section
      ref={setNodeRef}
      aria-label={t(it.board.column, { name: def.name, n: count })}
      data-testid="board-column"
      data-column={def.name}
      className={cn(
        "bg-muted/40 flex shrink-0 flex-col rounded-lg",
        mobile ? "w-full snap-center" : "w-72",
        scrollable || mobile ? "max-h-full" : "",
        isOver && "ring-primary/60 ring-2",
      )}
    >
      {withHeader ? (
        <div className="px-2.5 pt-2.5 pb-1.5">
          <ColumnHeader def={def} count={count} collapsed={false} onToggle={mobile ? null : onToggle} />
        </div>
      ) : null}
      <div
        ref={scrollRef}
        className={cn(
          "flex min-h-12 flex-col px-2",
          withHeader ? "" : "pt-2",
          (scrollable || mobile) && "overflow-y-auto",
        )}
      >
        <SortableContext items={tokens} strategy={verticalListSortingStrategy}>
          {tokens.length > VIRTUAL_THRESHOLD && scrollable ? (
            <VirtualCards tokens={tokens} context={context} scrollRef={scrollRef} />
          ) : (
            tokens.map((token) => <Card key={token} token={token} context={context} />)
          )}
        </SortableContext>
        {tokens.length === 0 ? <p className="text-muted-foreground px-1 py-2 text-xs">{it.board.empty}</p> : null}
      </div>
      {onCreate ? <AddCard name={def.name} onCreate={onCreate} /> : <div className="h-2" />}
    </section>
  );
}

/** Only the cards near the viewport are mounted (columns over 100 cards). */
function VirtualCards({
  tokens,
  context,
  scrollRef,
}: {
  tokens: string[];
  context: CardContext;
  scrollRef: React.RefObject<HTMLDivElement | null>;
}) {
  const virtualizer = useVirtualizer({
    count: tokens.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 104,
    overscan: 8,
    getItemKey: (index) => tokens[index]!,
  });
  const items = virtualizer.getVirtualItems();
  return (
    <div style={{ height: virtualizer.getTotalSize() }} className="relative shrink-0" data-testid="board-virtual">
      <div className="absolute inset-x-0 top-0" style={{ transform: `translateY(${items[0]?.start ?? 0}px)` }}>
        {items.map((item) => (
          <div key={item.key} data-index={item.index} ref={virtualizer.measureElement}>
            <Card token={tokens[item.index]!} context={context} />
          </div>
        ))}
      </div>
    </div>
  );
}

const Card = memo(function Card({ token, context }: { token: string; context: CardContext }) {
  const issue = context.data.byId.get(tokenIssue(token));
  const sortable = useSortable({ id: token, disabled: !context.canEdit || Boolean(issue?.archived_at) });
  if (!issue) return null;
  const key = `${context.projectKey}-${issue.number}`;
  const { onKeyDown, ...listeners } = sortable.listeners ?? {};

  return (
    <article
      ref={sortable.setNodeRef}
      style={{ transform: CSS.Transform.toString(sortable.transform), transition: sortable.transition }}
      {...sortable.attributes}
      {...listeners}
      aria-roledescription={undefined}
      aria-label={t(it.board.card, { key, title: issue.title })}
      data-card={token}
      data-testid="board-card"
      data-issue={key}
      className={cn(
        "bg-card focus-visible:ring-ring mb-2 cursor-pointer rounded-lg border p-2.5 shadow-xs outline-none select-none focus-visible:ring-2",
        sortable.isDragging && "opacity-40",
      )}
      onClick={() => context.onOpen(issue)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter") {
          e.preventDefault();
          context.onOpen(issue);
        } else if (e.altKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
          e.preventDefault();
          if (context.canEdit && !issue.archived_at) context.onKeyMove(token, e.key === "ArrowRight" ? 1 : -1);
        } else {
          (onKeyDown as React.KeyboardEventHandler | undefined)?.(e);
        }
      }}
    >
      <CardBody issue={issue} context={context} />
    </article>
  );
});

function CardBody({ issue, context }: { issue: IssueRow; context: CardContext }) {
  const { data, projectKey, blocked } = context;
  const done = data.statusById.get(issue.status_id)?.category === "done";
  const overdue = isOverdue(issue.due_date) && !done;
  const labels = issue.label_ids.map((id) => data.labelById.get(id)).filter((l) => l !== undefined);
  const assignees = issue.assignee_ids.map((id) => data.memberById.get(id)).filter((m) => m !== undefined);
  return (
    <>
      <div className="text-muted-foreground flex items-center gap-1.5 text-xs">
        <IssueTypeIcon type={issue.type} className="size-3.5" />
        <span className="font-mono">
          {projectKey}-{issue.number}
        </span>
        {blocked.has(issue.id) ? (
          <span className="bg-destructive/10 text-destructive rounded px-1 py-0.5 text-[10px] font-medium">
            {it.issue.blocked}
          </span>
        ) : null}
        <PriorityIcon priority={issue.priority} className="ml-auto size-3.5" />
      </div>
      <p
        className={cn(
          "mt-1 line-clamp-2 text-sm font-medium",
          issue.archived_at && "text-muted-foreground line-through",
        )}
      >
        {issue.title}
      </p>
      {labels.length > 0 || issue.due_date || assignees.length > 0 ? (
        <div className="mt-2 flex min-h-6 items-center gap-2">
          {labels.length > 0 ? (
            <span className="flex items-center gap-1">
              {labels.map((label) => (
                <span
                  key={label.id}
                  role="img"
                  aria-label={label.name}
                  title={label.name}
                  className="size-2.5 rounded-full"
                  style={{ backgroundColor: label.color }}
                />
              ))}
            </span>
          ) : null}
          {issue.due_date ? (
            <span
              className={cn(
                "flex items-center gap-1 text-xs",
                overdue ? "text-destructive font-medium" : "text-muted-foreground",
              )}
              title={t(overdue ? it.board.overdue : it.board.due, { date: formatDate(issue.due_date) })}
              data-overdue={overdue || undefined}
            >
              <CalendarDays className="size-3.5" aria-hidden="true" />
              {formatDate(issue.due_date).slice(0, 5)}
            </span>
          ) : null}
          {assignees.length > 0 ? (
            <span
              className="ml-auto flex items-center -space-x-1.5"
              title={assignees.map((u) => u.display_name).join(", ")}
              aria-label={`${it.issue.fields.assignees}: ${assignees.map((u) => u.display_name).join(", ")}`}
              role="img"
            >
              {assignees.slice(0, 3).map((user) =>
                user.avatar_url ? (
                  // eslint-disable-next-line @next/next/no-img-element -- remote Google avatars, tiny and already cached
                  <img
                    key={user.id}
                    src={user.avatar_url}
                    alt=""
                    referrerPolicy="no-referrer"
                    className="ring-card size-6 rounded-full ring-2"
                  />
                ) : (
                  <span
                    key={user.id}
                    className="bg-muted ring-card flex size-6 items-center justify-center rounded-full text-[10px] ring-2"
                  >
                    {initials(user.display_name)}
                  </span>
                ),
              )}
              {assignees.length > 3 ? (
                <span className="bg-muted ring-card flex size-6 items-center justify-center rounded-full text-[10px] ring-2">
                  +{assignees.length - 3}
                </span>
              ) : null}
            </span>
          ) : null}
        </div>
      ) : null}
      <span
        className="bg-muted mt-2 block h-1 overflow-hidden rounded-full"
        role="progressbar"
        aria-label={it.issue.fields.progress}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={issue.computed_progress}
      >
        <span className="bg-primary block h-full rounded-full" style={{ width: `${issue.computed_progress}%` }} />
      </span>
    </>
  );
}

function AddCard({ name, onCreate }: { name: string; onCreate: (title: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState("");
  if (!editing) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="text-muted-foreground m-1 justify-start"
        aria-label={t(it.board.addIn, { name })}
        onClick={() => setEditing(true)}
      >
        <Plus />
        {it.board.add}
      </Button>
    );
  }
  return (
    <form
      className="p-2"
      onSubmit={(e) => {
        e.preventDefault();
        if (!title.trim()) return;
        onCreate(title.trim());
        setTitle("");
      }}
    >
      <Input
        autoFocus
        value={title}
        maxLength={500}
        placeholder={it.board.addPlaceholder}
        aria-label={t(it.board.addIn, { name })}
        className="h-8"
        onChange={(e) => setTitle(e.target.value)}
        onBlur={() => !title.trim() && setEditing(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setTitle("");
            setEditing(false);
          }
        }}
      />
    </form>
  );
}

/** One column at a time with horizontal swipe; the tabs on top jump to a column. */
function MobileBoard({
  defs,
  counts,
  dragging,
  children,
}: {
  defs: ColumnDef[];
  counts: number[];
  dragging: boolean;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(0);
  const go = (index: number) => {
    const el = ref.current?.children[index];
    if (el instanceof HTMLElement) el.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  };
  return (
    <div className="flex flex-col gap-2">
      <div role="tablist" aria-label={it.board.columnTabs} className="flex gap-1 overflow-x-auto pb-1">
        {defs.map((def, index) => (
          <button
            key={def.id}
            type="button"
            role="tab"
            aria-selected={index === current}
            className={cn(
              "focus-visible:ring-ring flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-xs outline-none focus-visible:ring-2",
              index === current ? "bg-primary text-primary-foreground border-primary" : "bg-background",
            )}
            onClick={() => go(index)}
          >
            <span className="max-w-32 truncate">{def.name}</span>
            <span className="tabular-nums opacity-70">{counts[index]}</span>
          </button>
        ))}
      </div>
      <div
        ref={ref}
        data-testid="board"
        className={cn(
          "flex h-[calc(100dvh-19rem)] min-h-80 gap-3 overflow-x-auto",
          // Snapping fights the auto-scroll while a card is being dragged.
          dragging ? "" : "snap-x snap-mandatory",
        )}
        onScroll={(e) => {
          const el = e.currentTarget;
          const index = Math.round(el.scrollLeft / (el.scrollWidth / Math.max(1, defs.length)));
          setCurrent(Math.max(0, Math.min(defs.length - 1, index)));
        }}
      >
        {children}
      </div>
    </div>
  );
}
