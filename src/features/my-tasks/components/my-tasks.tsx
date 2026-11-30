"use client";

/**
 * "I miei task" (CLAUDE.md §5.2): cross-project, issues assigned to me that
 * are not done, grouped by due date. Status and progress are edited inline.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import { useApp } from "@/components/app-shell/app-context";
import { canWrite } from "@/features/auth/permissions";
import { IssueTypeIcon, PriorityIcon, ProgressBar, StatusBadge, StatusDot } from "@/features/issues/components/bits";
import { LazySelect, NumberField, StatusSelect } from "@/features/issues/components/fields";
import { useUpdateIssue } from "@/features/issues/hooks";
import type { StatusRow } from "@/features/issues/model";
import { localDay } from "@/features/timeline/geometry";
import { t } from "@/i18n/format";
import { it } from "@/i18n/it";
import { formatDate } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { BUCKETS, groupMyIssues, type Bucket } from "../buckets";
import { useMyTasks } from "../hooks";
import type { MyIssue } from "../queries";

const REVIEW_KEY = "taskme:me:review-done";

export function MyTasks() {
  const { member } = useApp();
  const canEdit = canWrite(member.role);
  const { issues, statuses, statusById, isLoading, isError } = useMyTasks();
  const update = useUpdateIssue();
  const today = useMemo(() => localDay(), []);

  const [reviewAsDone, setReviewAsDone] = useState(false);
  useEffect(() => {
    try {
      setReviewAsDone(window.localStorage.getItem(REVIEW_KEY) === "1");
    } catch {
      // Storage unavailable: keep the default.
    }
  }, []);
  const toggleReview = (on: boolean) => {
    setReviewAsDone(on);
    try {
      window.localStorage.setItem(REVIEW_KEY, on ? "1" : "0");
    } catch {
      // Storage unavailable: the choice lasts for this visit.
    }
  };

  const groups = useMemo(
    () => groupMyIssues(issues, statusById, today, reviewAsDone),
    [issues, statusById, today, reviewAsDone],
  );
  const statusesByProject = useMemo(() => {
    const map = new Map<string, StatusRow[]>();
    for (const s of statuses) map.set(s.project_id, [...(map.get(s.project_id) ?? []), s]);
    return map;
  }, [statuses]);
  const total = BUCKETS.reduce((sum, b) => sum + groups[b].length, 0);

  return (
    <section className="flex flex-col gap-5">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <h1 className="text-2xl font-semibold">{it.myTasks.title}</h1>
        <p className="text-muted-foreground text-sm" aria-live="polite">
          {isLoading ? it.issue.loading : t(it.myTasks.count, { n: total })}
        </p>
        <Label className="ml-auto flex items-center gap-2 text-sm font-normal">
          <Switch checked={reviewAsDone} onCheckedChange={toggleReview} />
          {it.myTasks.reviewAsDone}
        </Label>
      </header>

      {isError ? <p className="text-destructive text-sm">{it.errors.generic}</p> : null}
      {!isLoading && !isError && total === 0 ? (
        <p className="text-muted-foreground rounded-lg border border-dashed p-10 text-center text-sm">
          {it.myTasks.empty}
        </p>
      ) : null}

      {BUCKETS.filter((bucket) => groups[bucket].length > 0).map((bucket) => (
        <section key={bucket} aria-labelledby={`me-${bucket}`} data-testid="me-section" data-bucket={bucket}>
          <h2 id={`me-${bucket}`} className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
            <span className={cn(bucket === "overdue" && "text-destructive")}>{it.myTasks.sections[bucket]}</span>
            <span className="bg-muted text-muted-foreground rounded-full px-2 py-0.5 text-xs font-medium tabular-nums">
              {groups[bucket].length}
            </span>
          </h2>
          <ul className="divide-y rounded-lg border">
            {groups[bucket].map((issue) => (
              <Row
                key={issue.id}
                issue={issue}
                bucket={bucket}
                statuses={statusesByProject.get(issue.project_id) ?? []}
                canEdit={canEdit}
                onChange={(patch) => update.mutate({ id: issue.id, patch })}
              />
            ))}
          </ul>
        </section>
      ))}
    </section>
  );
}

function Row({
  issue,
  bucket,
  statuses,
  canEdit,
  onChange,
}: {
  issue: MyIssue;
  bucket: Bucket;
  statuses: StatusRow[];
  canEdit: boolean;
  onChange: (patch: { status_id?: string; progress?: number }) => void;
}) {
  const key = `${issue.project.key}-${issue.number}`;
  const status = statuses.find((s) => s.id === issue.status_id);
  return (
    <li
      className="grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1 px-3 py-1.5 md:grid-cols-[minmax(0,1fr)_9rem_10rem_6.5rem_9rem]"
      data-testid="me-row"
      data-issue={key}
    >
      <Link
        href={`/p/${issue.project.key}/issues/${key}`}
        className="focus-visible:ring-ring col-span-2 flex min-w-0 items-center gap-2 rounded text-sm outline-none hover:underline focus-visible:ring-2 md:col-span-1"
      >
        <IssueTypeIcon type={issue.type} />
        <span className="text-muted-foreground shrink-0 font-mono text-xs">{key}</span>
        <span className="truncate font-medium">{issue.title}</span>
        <PriorityIcon priority={issue.priority} className="size-3.5" />
      </Link>
      <span
        className="text-muted-foreground hidden min-w-0 items-center gap-1.5 text-xs md:flex"
        title={issue.project.name}
      >
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-sm"
          style={{ backgroundColor: issue.project.color }}
        />
        <span className="truncate">{issue.project.name}</span>
      </span>
      {canEdit && statuses.length > 0 ? (
        <LazySelect
          label={`${it.issue.fields.status} ${key}: ${status?.name ?? ""}`}
          display={
            <>
              <StatusDot color={status?.color ?? "#94a3b8"} />
              <span className="truncate">{status?.name}</span>
            </>
          }
        >
          <StatusSelect
            defaultOpen
            statuses={statuses}
            value={issue.status_id}
            aria-label={`${it.issue.fields.status} ${key}`}
            onChange={(status_id) => onChange({ status_id })}
          />
        </LazySelect>
      ) : (
        <StatusBadge status={status} />
      )}
      <span
        className={cn(
          "justify-self-end text-xs tabular-nums md:justify-self-start",
          bucket === "overdue" ? "text-destructive font-medium" : "text-muted-foreground",
        )}
      >
        {issue.due_date ? formatDate(issue.due_date) : it.issue.noDate}
      </span>
      {canEdit && issue.type !== "epic" ? (
        <Popover>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="focus-visible:ring-ring col-span-2 rounded px-1 py-1 outline-none focus-visible:ring-2 md:col-span-1"
              aria-label={`${it.issue.fields.progress} ${key}: ${issue.computed_progress}%`}
            >
              <ProgressBar value={issue.computed_progress} />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-40 p-2" align="end">
            <NumberField
              value={issue.progress}
              min={0}
              max={100}
              aria-label={it.issue.fields.progress}
              className="w-full"
              onChange={(v) => v !== null && onChange({ progress: v })}
            />
          </PopoverContent>
        </Popover>
      ) : (
        <ProgressBar value={issue.computed_progress} className="col-span-2 md:col-span-1" />
      )}
    </li>
  );
}
