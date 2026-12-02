"use client";

/**
 * Markdown description editor (Tiptap + @tiptap/markdown). Storage format is
 * Markdown in issues.description_md (CLAUDE.md §3.3), mentions included. The
 * extensions, the toolbar and the read-only view are shared with the comments.
 */
import { useState } from "react";
import { EditorContent, useEditor, type Editor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { AtSign, Bold, Code, Heading2, Italic, Link2, List, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { it } from "@/i18n/it";
import { cn } from "@/lib/utils";
import { mentionExtension, NO_MENTIONS, type MentionSource } from "@/features/comments/mention-extension";
import { normaliseLinkUrl } from "../link";

export const PROSE =
  "prose-sm max-w-none text-sm leading-relaxed [&_a]:text-primary [&_a]:underline [&_code]:bg-muted [&_code]:rounded [&_code]:px-1 [&_h1]:text-lg [&_h1]:font-semibold [&_h2]:text-base [&_h2]:font-semibold [&_h3]:font-semibold [&_ol]:list-decimal [&_ol]:pl-5 [&_p]:my-1.5 [&_pre]:bg-muted [&_pre]:rounded-md [&_pre]:p-2 [&_ul]:list-disc [&_ul]:pl-5 [&_blockquote]:border-l-2 [&_blockquote]:pl-3 [&_blockquote]:text-muted-foreground";

/**
 * Extensions of every Markdown editor and view of the app. `mentions` is the
 * live list of people `@` proposes; read-only views do not need one.
 */
export function editorExtensions(mentions: MentionSource = NO_MENTIONS) {
  return [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } },
    }),
    mentionExtension(mentions),
    Markdown,
  ];
}

export function Toolbar({
  editor,
  label = it.issue.fields.description,
  children,
}: {
  editor: Editor;
  /** Accessible name of the toolbar. */
  label?: string;
  /** Extra buttons, after the standard ones. */
  children?: React.ReactNode;
}) {
  const items = [
    { label: it.issue.toolbar.bold, icon: Bold, active: "bold", run: () => editor.chain().focus().toggleBold().run() },
    {
      label: it.issue.toolbar.italic,
      icon: Italic,
      active: "italic",
      run: () => editor.chain().focus().toggleItalic().run(),
    },
    {
      label: it.issue.toolbar.heading,
      icon: Heading2,
      active: "heading",
      run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
    },
    {
      label: it.issue.toolbar.bulletList,
      icon: List,
      active: "bulletList",
      run: () => editor.chain().focus().toggleBulletList().run(),
    },
    {
      label: it.issue.toolbar.orderedList,
      icon: ListOrdered,
      active: "orderedList",
      run: () => editor.chain().focus().toggleOrderedList().run(),
    },
    { label: it.issue.toolbar.code, icon: Code, active: "code", run: () => editor.chain().focus().toggleCode().run() },
  ];
  return (
    <div className="flex flex-wrap gap-0.5 border-b p-1" role="toolbar" aria-label={label}>
      {items.map(({ label, icon: Icon, active, run }) => (
        <Button
          key={label}
          type="button"
          size="icon-sm"
          variant={editor.isActive(active) ? "secondary" : "ghost"}
          aria-label={label}
          aria-pressed={editor.isActive(active)}
          title={label}
          onMouseDown={(e) => e.preventDefault()}
          onClick={run}
        >
          <Icon />
        </Button>
      ))}
      <LinkPopover editor={editor} />
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        aria-label={it.issue.toolbar.mention}
        title={it.issue.toolbar.mention}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          // The list opens on "@" at the start of a word.
          const { $from } = editor.state.selection;
          const before = $from.parent.textBetween(
            Math.max(0, $from.parentOffset - 1),
            $from.parentOffset,
            undefined,
            " ",
          );
          editor
            .chain()
            .focus()
            .insertContent(before && before !== " " ? " @" : "@")
            .run();
        }}
      >
        <AtSign />
      </Button>
      {children}
    </div>
  );
}

/** Link editor: address and text in a popover (replaces the old browser prompt). */
function LinkPopover({ editor }: { editor: Editor }) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [initialText, setInitialText] = useState("");
  const [range, setRange] = useState({ from: 0, to: 0 });
  const [invalid, setInvalid] = useState(false);
  const isLink = editor.isActive("link");

  const onOpenChange = (next: boolean) => {
    if (next) {
      // With the cursor inside a link, edit the whole link.
      editor.chain().extendMarkRange("link").run();
      const selection = editor.state.selection;
      const raw = editor.state.doc.textBetween(selection.from, selection.to, " ");
      // A double click selects the word with the space after it: the link covers the word only.
      const selected = raw.trim();
      const from = selection.from + (raw.length - raw.trimStart().length);
      const to = selection.to - (raw.length - raw.trimEnd().length);
      setRange(selected ? { from, to } : { from: selection.from, to: selection.from });
      setUrl((editor.getAttributes("link").href as string | undefined) ?? "");
      setText(selected);
      setInitialText(selected);
      setInvalid(false);
    }
    setOpen(next);
  };

  const apply = () => {
    const href = normaliseLinkUrl(url);
    if (!href) return setInvalid(true);
    const label = text.trim() || href;
    if (range.from !== range.to && label === initialText) {
      // Same text: only set the mark, keeping bold or italic inside the selection.
      editor.chain().focus().setTextSelection(range).setLink({ href }).run();
    } else {
      editor
        .chain()
        .focus()
        .insertContentAt(range, { type: "text", text: label, marks: [{ type: "link", attrs: { href } }] })
        .run();
    }
    setOpen(false);
  };

  const remove = () => {
    editor.chain().focus().setTextSelection(range).unsetLink().run();
    setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant={isLink ? "secondary" : "ghost"}
          aria-label={it.issue.toolbar.link}
          aria-pressed={isLink}
          title={it.issue.toolbar.link}
          onMouseDown={(e) => e.preventDefault()}
        >
          <Link2 />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-80"
        // Escape closes the popover only: it must not cancel the whole edit.
        onEscapeKeyDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          editor.commands.focus();
        }}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            apply();
          }}
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="link-url">{it.issue.toolbar.linkUrl}</Label>
            <Input
              id="link-url"
              type="text"
              inputMode="url"
              autoFocus
              value={url}
              placeholder={it.issue.toolbar.linkUrlPlaceholder}
              aria-invalid={invalid}
              aria-describedby={invalid ? "link-url-error" : undefined}
              onChange={(e) => {
                setUrl(e.target.value);
                setInvalid(false);
              }}
            />
            {invalid ? (
              <p id="link-url-error" className="text-destructive text-xs">
                {it.issue.toolbar.linkInvalid}
              </p>
            ) : null}
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="link-text">{it.issue.toolbar.linkText}</Label>
            <Input
              id="link-text"
              value={text}
              placeholder={it.issue.toolbar.linkTextPlaceholder}
              onChange={(e) => setText(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            {isLink ? (
              <Button type="button" variant="ghost" size="sm" onClick={remove}>
                {it.issue.toolbar.linkRemove}
              </Button>
            ) : null}
            <Button type="submit" size="sm">
              {it.issue.toolbar.linkApply}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/** Read-only Markdown rendering through the same schema as the editor (mentions become chips). */
export function MarkdownView({ markdown, className }: { markdown: string; className?: string }) {
  const editor = useEditor(
    {
      extensions: editorExtensions(),
      content: markdown,
      contentType: "markdown",
      editable: false,
      immediatelyRender: false,
    },
    [markdown],
  );
  return <EditorContent editor={editor} className={cn(PROSE, className)} />;
}

function Preview({ markdown, onEdit, disabled }: { markdown: string | null; onEdit: () => void; disabled?: boolean }) {
  if (!markdown) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onEdit}
        className="text-muted-foreground hover:bg-muted/50 focus-visible:ring-ring w-full rounded-md border border-dashed p-3 text-left text-sm outline-none focus-visible:ring-2 disabled:cursor-default"
      >
        {disabled ? it.issue.none : it.issue.descriptionEmpty}
      </button>
    );
  }
  return (
    <div
      role={disabled ? undefined : "button"}
      tabIndex={disabled ? undefined : 0}
      aria-label={disabled ? undefined : it.issue.edit}
      onClick={(e) => {
        if (disabled || (e.target as HTMLElement).closest("a")) return;
        onEdit();
      }}
      onKeyDown={(e) => {
        if (!disabled && e.key === "Enter") onEdit();
      }}
      className={cn(
        "focus-visible:ring-ring rounded-md p-1 outline-none focus-visible:ring-2",
        !disabled && "hover:bg-muted/40 cursor-text",
      )}
    >
      <MarkdownView markdown={markdown} />
    </div>
  );
}

function Editing({
  markdown,
  mentions,
  onSave,
  onCancel,
}: {
  markdown: string | null;
  mentions?: MentionSource;
  onSave: (md: string | null) => void;
  onCancel: () => void;
}) {
  const editor = useEditor({
    extensions: editorExtensions(mentions),
    content: markdown ?? "",
    contentType: "markdown",
    autofocus: "end",
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: cn(PROSE, "min-h-32 p-3 outline-none"),
        "aria-label": it.issue.fields.description,
        "aria-multiline": "true",
      },
    },
  });
  if (!editor) return null;

  const save = () => {
    const md = editor.isEmpty ? null : editor.getMarkdown().trim();
    onSave(md || null);
  };

  return (
    <div
      className="focus-within:ring-ring/50 rounded-md border focus-within:ring-3"
      onKeyDown={(e) => {
        // Keys typed in a popover (portalled outside this element) are not for the editor.
        if (!e.currentTarget.contains(e.target as Node)) return;
        // An Escape the editor used itself (closing the mention list) is not a cancel.
        if (e.key === "Escape" && !e.defaultPrevented) onCancel();
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) save();
      }}
    >
      <Toolbar editor={editor} />
      <EditorContent editor={editor} className="relative" />
      <div className="flex justify-end gap-2 border-t p-2">
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {it.issue.cancel}
        </Button>
        <Button type="button" size="sm" onClick={save}>
          {it.issue.save}
        </Button>
      </div>
    </div>
  );
}

export function DescriptionEditor({
  value,
  onChange,
  disabled,
  mentions,
}: {
  value: string | null;
  onChange: (md: string | null) => void;
  disabled?: boolean;
  /** People `@` proposes (who can read the project). */
  mentions?: MentionSource;
}) {
  const [editing, setEditing] = useState(false);
  if (editing && !disabled) {
    return (
      <Editing
        markdown={value}
        mentions={mentions}
        onCancel={() => setEditing(false)}
        onSave={(md) => {
          setEditing(false);
          if ((md ?? null) !== (value ?? null)) onChange(md);
        }}
      />
    );
  }
  return <Preview markdown={value} disabled={disabled} onEdit={() => setEditing(true)} />;
}
