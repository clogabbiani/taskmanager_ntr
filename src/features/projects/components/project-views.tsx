"use client";

/**
 * View switcher of a project page. The active view is in the URL (?v=timeline),
 * next to the filters, so links and saved views open the right one.
 */
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { IssueTable } from "@/features/issues/components/issue-table";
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
  /** URL of the page hosting the view (its query string holds the view state). */
  basePath?: string;
}) {
  const state = useViewState(projectId, basePath);
  const props = { projectId, projectKey, basePath };
  const enabled = PROJECT_VIEWS.filter((v) => v.enabled).map((v) => v.key);
  const kind: ViewKind = enabled.includes(state.kind) ? state.kind : "table";

  return (
    <div className="flex flex-col gap-3">
      <Tabs value={kind} onValueChange={(v) => state.setKind(v as ViewKind)}>
        <TabsList aria-label={it.project.viewsLabel}>
          {PROJECT_VIEWS.map((view) =>
            view.enabled ? (
              <TabsTrigger key={view.key} value={view.key}>
                {it.project.views[view.key]}
              </TabsTrigger>
            ) : (
              <Tooltip key={view.key}>
                <TooltipTrigger asChild>
                  {/* Wrapper keeps the tooltip working: disabled buttons emit no pointer events. */}
                  <span tabIndex={0}>
                    <TabsTrigger value={view.key} disabled>
                      {it.project.views[view.key]}
                    </TabsTrigger>
                  </span>
                </TooltipTrigger>
                <TooltipContent>{it.project.viewComingSoon}</TooltipContent>
              </Tooltip>
            ),
          )}
        </TabsList>
      </Tabs>
      <div role="tabpanel" aria-label={it.project.views[kind]}>
        {kind === "table" ? <IssueTable {...props} /> : null}
        {kind === "timeline" ? <TimelineView {...props} /> : null}
      </div>
    </div>
  );
}
