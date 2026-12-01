import { describe, expect, it } from "vitest";
import {
  attachmentUrl,
  displayFileName,
  fileKind,
  formatBytes,
  MAX_ATTACHMENT_BYTES,
  normaliseMimeType,
  parseStoragePath,
  previewKind,
  storageFileName,
  storagePath,
  uploadProblem,
} from "./files";

const WS = "00000000-0000-0000-0000-0000000000a1";
const ISSUE = "11111111-2222-3333-4444-555555555555";
const OBJECT = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";

describe("uploadProblem", () => {
  it("accepts up to 25 MB included", () => {
    expect(MAX_ATTACHMENT_BYTES).toBe(26_214_400);
    expect(uploadProblem(1)).toBeNull();
    expect(uploadProblem(MAX_ATTACHMENT_BYTES)).toBeNull();
  });

  it("rejects bigger and empty files", () => {
    expect(uploadProblem(MAX_ATTACHMENT_BYTES + 1)).toBe("file_too_large");
    expect(uploadProblem(0)).toBe("empty_file");
    expect(uploadProblem(-5)).toBe("empty_file");
    expect(uploadProblem(Number.NaN)).toBe("empty_file");
  });
});

describe("displayFileName", () => {
  it("keeps the last path segment and drops control characters", () => {
    expect(displayFileName(String.raw`C:\Users\me\Relazione finale.pdf`)).toBe("Relazione finale.pdf");
    expect(displayFileName("../../etc/passwd")).toBe("passwd");
    expect(displayFileName("nota\u0000\u0007.txt")).toBe("nota.txt");
    expect(displayFileName("  ")).toBe("file");
  });

  it("shortens long names keeping the extension", () => {
    const name = displayFileName(`${"a".repeat(300)}.pdf`);
    expect(name).toHaveLength(200);
    expect(name.endsWith(".pdf")).toBe(true);
  });
});

describe("storageFileName", () => {
  it("keeps only characters Storage accepts in an object key", () => {
    expect(storageFileName("Relazione finale (v2).pdf")).toBe("Relazione-finale-v2-.pdf");
    expect(storageFileName("perché è così.png")).toBe("perche-e-cosi.png");
    expect(storageFileName("報告書.pdf")).toBe("pdf");
    expect(storageFileName(String.raw`a/b\c?d#e%f&g.txt`)).toBe("c-d-e-f-g.txt");
  });

  it("cannot climb directories or hide the file", () => {
    expect(storageFileName("../../secret")).toBe("secret");
    expect(storageFileName("..")).toBe("file");
    expect(storageFileName(".env")).toBe("env");
    expect(storageFileName("a..b...c")).toBe("a.b.c");
    for (const name of ["../x", "a/../../b", String.raw`..\..\c`, "%2e%2e%2fd"]) {
      expect(storageFileName(name)).toMatch(/^[A-Za-z0-9][A-Za-z0-9._-]*$/);
    }
  });

  it("is at most 100 characters and keeps the extension", () => {
    const name = storageFileName(`${"x".repeat(250)}.jpeg`);
    expect(name).toHaveLength(100);
    expect(name.endsWith(".jpeg")).toBe(true);
  });
});

describe("storagePath", () => {
  it("builds workspace/<ws>/issue/<issue>/<uuid>-<name> and parses it back", () => {
    const path = storagePath(WS, ISSUE.toUpperCase(), OBJECT, "Foto di gruppo.JPG");
    expect(path).toBe(`workspace/${WS}/issue/${ISSUE}/${OBJECT}-Foto-di-gruppo.JPG`);
    expect(parseStoragePath(path)).toEqual({
      workspaceId: WS,
      issueId: ISSUE,
      objectId: OBJECT,
      fileName: "Foto-di-gruppo.JPG",
    });
  });

  it("refuses paths of another shape", () => {
    for (const path of [
      `workspace/${WS}/issue/${ISSUE}/file.png`,
      `workspace/${WS}/issue/${ISSUE}/${OBJECT}-a/b.png`,
      `workspace/${WS}/${ISSUE}/${OBJECT}-a.png`,
      `/workspace/${WS}/issue/${ISSUE}/${OBJECT}-a.png`,
      `workspace/${WS}/issue/${ISSUE}/../${ISSUE}/${OBJECT}-a.png`,
      "",
    ]) {
      expect(parseStoragePath(path), path).toBeNull();
    }
  });
});

describe("fileKind and previewKind", () => {
  it("recognises the family from the content type, then from the extension", () => {
    expect(fileKind("image/png", "x")).toBe("image");
    expect(fileKind("application/pdf", "x")).toBe("pdf");
    expect(fileKind("", "report.PDF")).toBe("pdf");
    expect(fileKind("application/octet-stream", "dati.xlsx")).toBe("sheet");
    expect(fileKind(null, "verbale.docx")).toBe("document");
    expect(fileKind("text/plain", "note")).toBe("text");
    expect(fileKind("application/zip", "tutto.zip")).toBe("archive");
    expect(fileKind("video/mp4", "clip")).toBe("video");
    expect(fileKind(undefined, "senza-estensione")).toBe("other");
  });

  it("previews browser images and PDFs only", () => {
    expect(previewKind("image/png", "a.png")).toBe("image");
    expect(previewKind("image/jpeg", "a.jpg")).toBe("image");
    expect(previewKind("application/pdf", "a.pdf")).toBe("pdf");
    expect(previewKind("image/heic", "a.heic")).toBeNull();
    expect(previewKind("image/svg+xml", "a.svg")).toBeNull();
    expect(previewKind("", "a.webp")).toBe("image");
    expect(previewKind("application/zip", "a.zip")).toBeNull();
  });
});

describe("normaliseMimeType", () => {
  it("keeps a well-formed type and replaces anything else", () => {
    expect(normaliseMimeType("Image/PNG")).toBe("image/png");
    expect(normaliseMimeType("application/vnd.ms-excel")).toBe("application/vnd.ms-excel");
    expect(normaliseMimeType("")).toBe("application/octet-stream");
    expect(normaliseMimeType("text/html; charset=utf-8")).toBe("application/octet-stream");
    expect(normaliseMimeType(null)).toBe("application/octet-stream");
  });
});

describe("formatBytes", () => {
  it("uses Italian decimals", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(900)).toBe("900 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(2 * 1024 * 1024)).toBe("2 MB");
    expect(formatBytes(MAX_ATTACHMENT_BYTES)).toBe("25 MB");
    expect(formatBytes(1_300_000_000)).toBe("1,2 GB");
  });
});

describe("attachmentUrl", () => {
  it("is a stable app URL", () => {
    expect(attachmentUrl(OBJECT)).toBe(`/api/attachments/${OBJECT}`);
    expect(attachmentUrl(OBJECT, true)).toBe(`/api/attachments/${OBJECT}?download=1`);
  });
});
