"use client";

/**
 * View switcher of a project page. The active view is in the URL (?v=timeline),
 * next to the filters, so links and saved views open the right one.
 */
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { BoardView } from "@/features/board/components/board-view";
import { CalendarView } from "@/features/calendar/components/calendar-view";
import { IssueTable } from "@/features/issues/components/issue-table";
import { useProjectRealtime } from "@/features/realtime/use-project-realtime";
import { TimelineView } from "@/features/timeline/components/timeline-view";
import { useViewState, type ViewKind } from "@/features/views/use-view-state";
import { it } from "@/i18n/it";
import { PROJECT_VIEWS } from "../views";

export function ProjectViews({
  projectId,
  projectKey,
  basePath = `/p/${projectKey}`,
}: {
  projectId: string;
  projectKey: string;
  /** URL of the page hosting the views (its query string holds the view state). */
  basePath?: string;
}) {
  const state = useViewState(projectId, basePath);
  const props = { projectId, projectKey, basePath };
  // Changes made elsewhere (another browser, a colleague) refresh every view.
  useProjectRealtime(projectId);

  return (
    <div className="flex flex-col gap-3">
      <Tabs value={state.kind} onValueChange={(v) => state.setKind(v as ViewKind)}>
        <TabsList aria-label={it.project.viewsLabel}>
          {PROJECT_VIEWS.map((view) => (
            <TabsTrigger key={view} value={view}>
              {it.project.views[view]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div role="tabpanel" aria-label={it.project.views[state.kind]}>
        {state.kind === "table" ? <IssueTable {...props} /> : null}
        {state.kind === "board" ? <BoardView {...props} /> : null}
        {state.kind === "timeline" ? <TimelineView {...props} /> : null}
        {state.kind === "calendar" ? <CalendarView {...props} /> : null}
      </div>
    </div>
  );
}
