// The native side of the editor: file dialogs, PDF export and the unsaved-changes flag. In the desktop
// app they are the calls that the preload script exposes as `window.native` (implemented in
// electron/main.ts); in a plain browser (the built UI served by any static server) the same calls are
// made with the File System Access API where there is one (Chromium), else with a file input and a
// download, and PDF export is the browser's print dialog. Either way the PDF is printed from a document of its own
// (`pdfDocument` in pdf.ts), never from the editor's page.

import { must } from '../src/util.ts';

type NativeApi = {
  open(): Promise<{ path: string; name: string; data: string } | null>;
  save(data: string, name: string, path: string | null): Promise<{ path: string; name: string } | null>;
  /** Writes standalone HTML document `html` as a PDF; `title` is the name it is offered under. False when canceled. */
  pdf(html: string, title: string): Promise<boolean>;
  setUnsaved(v: boolean): void;
};

/** The File System Access API is not in the DOM typings of every setup: just what is used here. */
type FileHandle = {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>;
};

type Picker = {
  showOpenFilePicker?: (o: unknown) => Promise<FileHandle[]>;
  showSaveFilePicker?: (o: unknown) => Promise<FileHandle>;
};

const TYPES = [{ description: 'Scores', accept: { 'text/plain': ['.txt'], 'application/xml': ['.musicxml', '.xml'] } }];

/** The handles of the files opened or saved in this page, by the path the editor keeps for them (the name; there are no real paths in a browser). */
const handles = new Map<string, FileHandle>();

/** A user canceling a picker rejects with an AbortError, which is no failure. */
const canceled = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Lets the user choose a file through an `<input type=file>` (the fallback without a file picker API). */
function pickWithInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.txt,.musicxml,.xml';
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

const browserApi: NativeApi = {
  async open() {
    const w = window as unknown as Picker;
    try {
      if (w.showOpenFilePicker) {
        const [h] = await w.showOpenFilePicker({ types: TYPES });
        handles.set(h.name, h);
        return { path: h.name, name: h.name, data: await (await h.getFile()).text() };
      }
      const f = await pickWithInput();
      return f ? { path: f.name, name: f.name, data: await f.text() } : null;
    } catch (e) {
      if (canceled(e)) return null;
      throw e;
    }
  },
  async save(data, name, path) {
    const w = window as unknown as Picker;
    try {
      let h = path ? handles.get(path) : undefined;
      if (!h && w.showSaveFilePicker) {
        h = await w.showSaveFilePicker({ suggestedName: name, types: TYPES });
        handles.set(h.name, h);
      }
      if (h) {
        const out = await h.createWritable();
        await out.write(data);
        await out.close();
        return { path: h.name, name: h.name };
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' }));
      a.download = name;
      a.click();
      URL.revokeObjectURL(a.href);
      return { path: name, name };
    } catch (e) {
      if (canceled(e)) return null;
      throw e;
    }
  },
  pdf(html, title) {
    // The document is printed from a hidden frame; "Save as PDF" is the printer to choose. Chromium offers the top
    // document's title as the file name, so it is the PDF's title while the dialog is open.
    return new Promise((resolve) => {
      const frame = Object.assign(document.createElement('iframe'), { srcdoc: html });
      frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:0;height:0;border:0';
      frame.onload = () => {
        const old = document.title;
        document.title = title;
        try {
          must(frame.contentWindow).print();
        } finally {
          document.title = old;
          frame.remove();
        }
        resolve(true);
      };
      document.body.appendChild(frame);
    });
  },
  setUnsaved(v) {
    window.onbeforeunload = v ? (e) => e.preventDefault() : null;
  },
};

/** The bridge to the main process in the desktop app, else the browser implementation. */
export const native: NativeApi = (window as unknown as { native?: NativeApi }).native ?? browserApi;

/** Whether paths are real file paths that survive a restart (the desktop app), not browser handles. */
export const hasRealPaths = (window as unknown as { native?: NativeApi }).native !== undefined;
