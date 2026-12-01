"use client";

import { useRef, useState } from "react";
import { Upload } from "lucide-react";
import { cn } from "@/lib/utils";

const hasFiles = (event: React.DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");

/**
 * Area that accepts files dragged from the desktop. A nested zone (the comment
 * editor inside the issue panel) takes the drop for itself.
 */
export function DropZone({
  onFiles,
  disabled,
  hint,
  className,
  children,
}: {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  /** Text shown over the area while files hover on it. */
  hint: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [over, setOver] = useState(false);
  // dragenter/dragleave fire for every child: count them to know when the pointer really left.
  const depth = useRef(0);

  const reset = () => {
    depth.current = 0;
    setOver(false);
  };

  return (
    <div
      data-testid="drop-zone"
      className={cn("relative", className)}
      onDragEnter={(e) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        depth.current += 1;
        setOver(true);
      }}
      onDragOver={(e) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (disabled || !hasFiles(e)) return;
        e.stopPropagation();
        depth.current = Math.max(0, depth.current - 1);
        if (depth.current === 0) setOver(false);
      }}
      onDrop={(e) => {
        if (disabled || !hasFiles(e)) return;
        e.preventDefault();
        e.stopPropagation();
        reset();
        const files = Array.from(e.dataTransfer.files);
        if (files.length > 0) onFiles(files);
      }}
    >
      {children}
      {over ? (
        <div
          aria-hidden="true"
          className="border-primary bg-background/85 text-primary pointer-events-none absolute inset-0 z-20 flex items-center justify-center gap-2 rounded-md border-2 border-dashed text-sm font-medium"
        >
          <Upload className="size-4" />
          {hint}
        </div>
      ) : null}
    </div>
  );
}
