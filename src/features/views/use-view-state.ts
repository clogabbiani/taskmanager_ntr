"use client";

/**
 * View state (ADR-003): the active view, filters, sort, grouping and the
 * view-specific settings (timeline zoom, collapsed groups, board grouping…)
 * live in the URL; column visibility/order/sizes are per-user display
 * preferences kept in localStorage per project. A saved view carries both.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import {
  parseFilters,
  parseGroup,
  parseSort,
  serializeView,
  type Filters,
  type GroupBy,
  type SortItem,
  type ViewConfig,
} from "./filters";

export const VIEW_KINDS = ["table", "board", "timeline", "calendar"] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];

const isKind = (v: string | null): v is ViewKind => (VIEW_KINDS as readonly string[]).includes(v ?? "");

/**
 * View-specific settings stored in the URL and in saved views:
 * zoom + collapsed (timeline), by + lanes (board), cal (calendar mode).
 */
export const VIEW_PARAMS = ["zoom", "collapsed", "by", "lanes", "cal"] as const;
export type ViewParam = (typeof VIEW_PARAMS)[number];

export const COLUMN_IDS = [
  "key",
  "title",
  "status",
  "assignees",
  "type",
  "priority",
  "labels",
  "start_date",
  "due_date",
  "planned_days",
  "progress",
  "risk",
  "external_collaborators",
] as const;

export type ColumnId = (typeof COLUMN_IDS)[number];

export type ColumnState = { visible: ColumnId[]; order: ColumnId[]; sizes: Partial<Record<ColumnId, number>> };

export const DEFAULT_COLUMNS: ColumnState = {
  visible: COLUMN_IDS.filter((c) => c !== "external_collaborators"),
  order: [...COLUMN_IDS],
  sizes: {},
};

const isColumn = (c: string): c is ColumnId => (COLUMN_IDS as readonly string[]).includes(c);

/** Sanitises a stored/saved column state; unknown ids are dropped, new columns appended. */
export function normaliseColumns(raw: ViewConfig["columns"] | null | undefined): ColumnState {
  if (!raw) return DEFAULT_COLUMNS;
  const order = raw.order.filter(isColumn);
  for (const c of COLUMN_IDS) if (!order.includes(c)) order.push(c);
  const sizes: ColumnState["sizes"] = {};
  for (const [k, v] of Object.entries(raw.sizes ?? {})) if (isColumn(k)) sizes[k] = v;
  return { visible: raw.visible.filter(isColumn), order, sizes };
}

type Params = { get(name: string): string | null };

/** Query string of a view: filters, sort, grouping and the view-specific settings. */
export function viewQuery(params: Params, filters: Filters, sort: SortItem[], group: GroupBy): URLSearchParams {
  const qs = serializeView(filters, sort, group);
  for (const key of VIEW_PARAMS) {
    const value = params.get(key);
    if (value) qs.set(key, value);
  }
  return qs;
}

/** Full URL of a view. The default view (table) and no saved view add nothing. */
export function viewUrl(basePath: string, query: URLSearchParams, kind: ViewKind, viewId: string | null): string {
  const qs = new URLSearchParams(query);
  if (kind !== "table") qs.set("v", kind);
  if (viewId) qs.set("view", viewId);
  const str = qs.toString();
  return str ? `${basePath}?${str}` : basePath;
}

const storageKey = (projectId: string) => `taskme:columns:${projectId}`;

function readColumns(projectId: string): ColumnState {
  try {
    const raw = window.localStorage.getItem(storageKey(projectId));
    return raw ? normaliseColumns(JSON.parse(raw) as ViewConfig["columns"]) : DEFAULT_COLUMNS;
  } catch {
    return DEFAULT_COLUMNS;
  }
}

/**
 * `basePath` is the view's own URL (e.g. /p/NBI). While the issue side panel is
 * open the URL is /p/NBI/issues/NBI-3 without query: the last params seen on
 * the base path are kept so the view underneath does not lose its state.
 */
export function useViewState(projectId: string, basePath: string) {
  const pathname = usePathname();
  const liveParams = useSearchParams();
  const stable = useRef(liveParams);
  if (pathname === basePath) stable.current = liveParams;
  const params = pathname === basePath ? liveParams : stable.current;

  const filters = useMemo(() => parseFilters(params), [params]);
  const sort = useMemo(() => parseSort(params), [params]);
  const group = useMemo(() => parseGroup(params), [params]);
  const viewId = params.get("view");
  const rawKind = params.get("v");
  const kind: ViewKind = isKind(rawKind) ? rawKind : "table";

  // The native History API keeps useSearchParams in sync without a server
  // round trip, so zooming or collapsing a group is instant.
  const write = useCallback((url: string) => window.history.replaceState(null, "", url), []);

  const navigate = useCallback(
    (f: Filters, s: SortItem[], g: GroupBy) => write(viewUrl(basePath, viewQuery(params, f, s, g), kind, viewId)),
    [write, basePath, params, kind, viewId],
  );

  /** Sets (or clears, with null) view-specific settings. */
  const setParams = useCallback(
    (patch: Partial<Record<ViewParam, string | null>>) => {
      const qs = viewQuery(params, filters, sort, group);
      for (const [key, value] of Object.entries(patch)) {
        if (value) qs.set(key, value);
        else qs.delete(key);
      }
      write(viewUrl(basePath, qs, kind, viewId));
    },
    [write, basePath, params, filters, sort, group, kind, viewId],
  );

  /** Switches view keeping the filters; a saved view belongs to one kind, so it is dropped. */
  const setKind = useCallback(
    (next: ViewKind) => write(viewUrl(basePath, viewQuery(params, filters, sort, group), next, null)),
    [write, basePath, params, filters, sort, group],
  );

  const [columns, setColumnsState] = useState<ColumnState>(DEFAULT_COLUMNS);
  useEffect(() => setColumnsState(readColumns(projectId)), [projectId]);

  const setColumns = useCallback(
    (next: ColumnState) => {
      setColumnsState(next);
      try {
        window.localStorage.setItem(storageKey(projectId), JSON.stringify(next));
      } catch {
        // Storage unavailable (private mode): keep the in-memory state.
      }
    },
    [projectId],
  );

  /** Applies a saved view: its query string becomes the URL, its columns the display. */
  const applyView = useCallback(
    (id: string | null, config?: ViewConfig, viewKind: ViewKind = kind) => {
      write(viewUrl(basePath, new URLSearchParams(config?.query ?? ""), viewKind, id));
      if (config?.columns) setColumns(normaliseColumns(config.columns));
    },
    [write, basePath, kind, setColumns],
  );

  const currentConfig = useCallback(
    (): ViewConfig => ({
      query: viewQuery(params, filters, sort, group).toString(),
      ...(kind === "table"
        ? {
            columns: { visible: columns.visible, order: columns.order, sizes: columns.sizes as Record<string, number> },
          }
        : {}),
    }),
    [params, filters, sort, group, kind, columns],
  );

  return {
    kind,
    filters,
    sort,
    group,
    viewId,
    columns,
    param: (key: ViewParam) => params.get(key),
    setFilters: (f: Filters) => navigate(f, sort, group),
    setSort: (s: SortItem[]) => navigate(filters, s, group),
    setGroup: (g: GroupBy) => navigate(filters, sort, g),
    setParams,
    setKind,
    setColumns,
    applyView,
    currentConfig,
  };
}

export type ViewState = ReturnType<typeof useViewState>;
