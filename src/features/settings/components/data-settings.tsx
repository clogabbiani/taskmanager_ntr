"use client";

/** Impostazioni → Dati (CLAUDE.md §6.5): manual exports, built server-side with the user's permissions. */
import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { it } from "@/i18n/it";

export function DataSettings({ projects }: { projects: { key: string; name: string }[] }) {
  const [project, setProject] = useState(projects[0]?.key ?? "");

  return (
    <div className="flex max-w-xl flex-col gap-8">
      <p className="text-muted-foreground text-sm">{it.data.intro}</p>

      <section className="flex flex-col gap-2" aria-labelledby="export-all-title">
        <h2 id="export-all-title" className="text-lg font-semibold">
          {it.data.exportAll}
        </h2>
        <p className="text-muted-foreground text-sm">{it.data.exportAllHint}</p>
        <Button asChild variant="outline" className="w-fit">
          {/* A plain link: the browser downloads the file the server builds. */}
          <a href="/api/export/workspace" download>
            <Download />
            {it.data.exportAll}
          </a>
        </Button>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="export-csv-title">
        <h2 id="export-csv-title" className="text-lg font-semibold">
          {it.data.exportCsv}
        </h2>
        <p className="text-muted-foreground text-sm">{it.data.exportCsvHint}</p>
        {projects.length > 0 ? (
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="export-project">{it.data.project}</Label>
              <Select value={project} onValueChange={setProject}>
                <SelectTrigger id="export-project" className="w-64 max-w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {projects.map((p) => (
                    <SelectItem key={p.key} value={p.key}>
                      <span className="text-muted-foreground font-mono text-xs">{p.key}</span>
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Button asChild variant="outline">
              <a href={`/api/export/issues?project=${encodeURIComponent(project)}`} download>
                <Download />
                {it.data.exportCsv}
              </a>
            </Button>
          </div>
        ) : (
          <p className="text-muted-foreground text-sm">{it.quickCreate.noProjects}</p>
        )}
      </section>

      <section className="flex flex-col gap-1" aria-labelledby="backups-title">
        <h2 id="backups-title" className="text-lg font-semibold">
          {it.data.backups}
        </h2>
        <p className="text-muted-foreground text-sm">{it.data.backupsHint}</p>
      </section>
    </div>
  );
}
