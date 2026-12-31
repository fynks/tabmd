// All UI: icons, theme, toast, table render, inline edit, menu, drag, dialog.
import {
  Activity,
  ArrowDownAZ,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Columns3,
  Copy,
  EllipsisVertical,
  GripVertical,
  Import,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Redo2,
  Rows3,
  Sun,
  Table2,
  Trash,
  Undo2,
} from "lucide";
import {
  Editor,
  analyze,
  check,
  escapeHtml,
  format,
  matchKey,
  parse,
  splitNames,
  type Format,
  type Target,
} from "./table.js";

type IconNode = [
  tag: string,
  attrs: Record<string, string | number | undefined>,
][];
const ICONS: Record<string, IconNode> = {
  activity: Activity,
  "arrow-down-a-z": ArrowDownAZ,
  "chevron-down": ChevronDown,
  "chevron-left": ChevronLeft,
  "chevron-right": ChevronRight,
  "chevron-up": ChevronUp,
  "columns-3": Columns3,
  copy: Copy,
  "ellipsis-vertical": EllipsisVertical,
  "grip-vertical": GripVertical,
  import: Import,
  moon: Moon,
  "panel-left-close": PanelLeftClose,
  "panel-left-open": PanelLeftOpen,
  plus: Plus,
  "redo-2": Redo2,
  "rows-3": Rows3,
  sun: Sun,
  "table-2": Table2,
  trash: Trash,
  "undo-2": Undo2,
};

function svg(node: IconNode, size: number): string {
  const body = node
    .map(([tag, a]) => {
      const s = Object.entries(a)
        .map(([k, v]) => ` ${k}="${String(v).replace(/"/g, "&quot;")}"`)
        .join("");
      return `<${tag}${s} />`;
    })
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}
export function icon(name: string, size = 16): string {
  const n = ICONS[name];
  return n ? svg(n, size) : "";
}
export function renderIcons(root: ParentNode = document): void {
  root.querySelectorAll("i[data-lucide]").forEach((el) => {
    const n = ICONS[el.getAttribute("data-lucide") ?? ""];
    if (!n) return;
    const tmp = document.createElement("template");
    tmp.innerHTML = icon(el.getAttribute("data-lucide") ?? "", 16);
    const s = tmp.content.firstElementChild as SVGElement;
    if (el.className) s.setAttribute("class", el.className);
    el.replaceWith(s);
  });
}

// --- Elements & state ---

const $ = (id: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(`#${id}`);
  if (!el) throw new Error(`Missing #${id}`);
  return el;
};
const btn = (id: string): HTMLButtonElement => $(id) as HTMLButtonElement;
export const els = {
  themeToggle: btn("themeToggle"),
  sidebarToggle: btn("sidebarToggle"),
  undo: btn("undoBtn"),
  redo: btn("redoBtn"),
  source: $("input") as HTMLTextAreaElement,
  output: $("output") as HTMLTextAreaElement,
  format: $("outputFormat") as HTMLSelectElement,
  parse: btn("parseBtn"),
  clear: btn("clearBtn"),
  copy: btn("copyBtn"),
  analyzeBtn: btn("analyzeBtn"),
  sort: btn("sortRowsBtn"),
  reorder: btn("reorderBtn"),
  addColumn: btn("addColumnBtn"),
  addRow: btn("addRowBtn"),
  analysis: $("analysisSection") as HTMLDetailsElement,
  analysisOut: $("analysisOutput"),
  analysisSummary: $("analysisSummary"),
  copyAnalysis: btn("copyAnalysisBtn"),
  viewport: $("tableViewport"),
  empty: $("emptyState"),
  emptyImport: btn("emptyImportBtn"),
  host: $("tableHost"),
  status: $("tableStatus"),
  toast: $("notification"),
  menu: $("contextMenu"),
  dialog: $("columnDialog") as HTMLDialogElement,
  colName: $("columnName") as HTMLInputElement,
  colMembers: $("columnMembers") as HTMLTextAreaElement,
  colHint: $("columnMatchHint"),
  colMarked: $("columnMarked") as HTMLInputElement,
  colUnmarked: $("columnUnmarked") as HTMLInputElement,
  colCreate: $("columnCreateRows") as HTMLInputElement,
  colCancel: btn("columnCancelBtn"),
};
const STORAGE_KEY = "tabmd:state";

/** Persist the current table so a refresh restores it. */
function saveState(): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        table: editor.state,
        format: outputFormat,
      }),
    );
  } catch {
    /* private mode or quota exceeded */
  }
}

/** Load a previously saved table (if any) so the page survives a refresh. */
export function restoreState(): boolean {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    /* private mode */
  }
  if (!raw) return false;
  try {
    const saved = JSON.parse(raw) as { table?: unknown; format?: string };
    if (!saved.table) return false;
    editor.load(saved.table as Parameters<typeof editor.load>[0]);
    if (
      saved.format === "markdown" ||
      saved.format === "json" ||
      saved.format === "html"
    ) {
      setFormat(saved.format);
      els.format.value = saved.format;
    }
    return true;
  } catch {
    /* corrupt storage */
    return false;
  }
}

export const editor = new Editor(undefined, saveState);
export let outputFormat: Format = "markdown";
export const setFormat = (f: Format): void => {
  outputFormat = f;
  saveState();
};

const pendingEdits = new Set<HTMLElement>();
let version = 0;
let toastTimer: number | undefined;
let parseTimer: number | undefined;
export const clearParseTimer = (): void => window.clearTimeout(parseTimer);
export const hasPendingEdits = (): boolean => pendingEdits.size > 0;

// --- Toast & clipboard ---

export type ToastKind = "success" | "warning" | "error" | "info";
export function notify(
  msg: string,
  kind: ToastKind = "success",
  ms = 3000,
): void {
  window.clearTimeout(toastTimer);
  els.toast.replaceChildren();
  if (kind === "success") {
    const i = document.createElement("span");
    i.className = "toast-icon";
    i.textContent = "✓";
    els.toast.append(i);
  }
  els.toast.append(document.createTextNode(msg));
  els.toast.hidden = false;
  els.toast.className = `toast toast-${kind}`;
  els.toast.setAttribute("role", kind === "error" ? "alert" : "status");
  toastTimer = window.setTimeout(() => {
    els.toast.hidden = true;
  }, ms);
}
export async function copyText(value: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(value);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = value;
    ta.style.cssText = "position:fixed;inset:0 auto auto -10000px;opacity:0";
    document.body.append(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      /* denied */
    }
    ta.remove();
    return ok;
  }
}
export function flash(btn: HTMLElement, ok: boolean): void {
  btn.classList.toggle("is-success", ok);
  window.setTimeout(() => btn.classList.remove("is-success"), 1400);
}

// --- Theme ---

export function setTheme(theme: "light" | "dark", persist = true): void {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  const label =
    theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
  els.themeToggle.setAttribute("aria-label", label);
  els.themeToggle.title = label;
  els.themeToggle.querySelector(".visually-hidden")!.textContent = label;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme === "dark" ? "#0b101a" : "#f8fafc");
  if (persist)
    try {
      localStorage.setItem("theme", theme);
    } catch {
      /* private mode */
    }
}
export function initTheme(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("theme");
  } catch {
    /* ignore */
  }
  setTheme(
    saved === "dark" || saved === "light"
      ? saved
      : window.matchMedia?.("(prefers-color-scheme: dark)")?.matches
        ? "dark"
        : "light",
    false,
  );
}

// --- Sidebar ---

export function setSidebar(open: boolean, persist = true): void {
  document
    .querySelector(".app-shell")!
    .classList.toggle("sidebar-collapsed", !open);
  els.sidebarToggle.setAttribute("aria-pressed", String(open));
  els.sidebarToggle.setAttribute(
    "aria-label",
    open ? "Collapse sidebar" : "Expand sidebar",
  );
  els.sidebarToggle.querySelector(".visually-hidden")!.textContent = open
    ? "Collapse sidebar"
    : "Expand sidebar";
  if (persist)
    try {
      localStorage.setItem("sidebar", open ? "open" : "collapsed");
    } catch {
      /* private mode */
    }
}
export function initSidebar(): void {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem("sidebar");
  } catch {
    /* ignore */
  }
  setSidebar(saved !== "collapsed", false);
}

// --- Render (table + output + analysis + status + history in one pass) ---

const trigger = (kind: "row" | "column"): string =>
  `<button type="button" class="trigger" data-menu-trigger="${kind}" tabindex="-1" contenteditable="false" draggable="false" aria-haspopup="menu" aria-label="${kind === "column" ? "Column actions" : "Row actions"}">${icon("ellipsis-vertical", 14)}</button>`;

export function render(focus?: Target): void {
  version++;
  const { headers, alignments, rows } = editor.state;
  const ok = editor.isValid;
  const cell = (
    value: string,
    field: "header" | "cell",
    r: number,
    c: number,
  ): string => {
    const label =
      field === "header"
        ? `Edit header ${c + 1}: ${value}`
        : `Edit row ${r + 1}, ${headers[c] || `column ${c + 1}`}`;
    const drag = editor.reorder ? ` draggable="true"` : "";
    const aria =
      editor.reorder && field === "header"
        ? ` aria-label="Column ${c + 1}: ${value}. Drag to reorder, or Alt plus Left or Right."`
        : ` aria-label="${escapeHtml(label)}"`;
    return `<${field === "header" ? "th" : "td"} data-v="${version}" data-col="${c}"${field === "cell" ? ` data-row="${r}"` : ""} data-editable="${field}" class="align-${alignments[c] ?? "left"}"${field === "header" ? ` scope="col" tabindex="-1"${drag}${aria}` : ""}><span class="cell-text" contenteditable="${String(!editor.reorder)}" tabindex="0" spellcheck="false"${field === "cell" ? aria : ""}>${escapeHtml(value)}</span>${field === "header" ? trigger("column") : ""}</${field === "header" ? "th" : "td"}>`;
  };
  const addColTh = `<th class="add-col-th" data-action="add-column" tabindex="0" role="button" aria-label="Add column"><span class="add-col-inner">${icon("plus", 14)}<span>Add column</span></span></th>`;
  const addRowTr = `<tr class="add-row-tr" data-action="add-row" tabindex="0" role="button" aria-label="Add row"><td class="add-row-cell" colspan="${headers.length + 1}">${icon("plus", 14)}<span>Add row</span></td></tr>`;
  const table = ok
    ? `<table class="data-table" aria-label="Editable table"><caption class="visually-hidden">Table editor. Edit each header and cell inline.</caption><thead><tr><th class="gutter" aria-hidden="true"></th>${headers.map((h, c) => cell(h, "header", -1, c)).join("")}${addColTh}</tr></thead><tbody>${rows.map((row, r) => `<tr data-v="${version}" data-row="${r}"${editor.reorder ? ` draggable="true" tabindex="0" aria-label="Row ${r + 1}. Drag to reorder, or Alt plus Up or Down."` : ""}><td class="gutter">${trigger("row")}</td>${row.map((v, c) => cell(v, "cell", r, c)).join("")}</tr>`).join("")}${addRowTr}</tbody></table>`
    : "";
  els.empty.hidden = ok;
  els.host.hidden = !ok;
  els.host.innerHTML = table;
  els.viewport.classList.toggle("reorder-mode", editor.reorder);
  els.viewport.setAttribute("aria-busy", "false");
  els.reorder.classList.toggle("is-active", editor.reorder);
  els.reorder.setAttribute("aria-pressed", String(editor.reorder));
  els.reorder.querySelector("span")!.textContent = editor.reorder
    ? "Done"
    : "Reorder";
  els.undo.disabled = !editor.canUndo;
  els.redo.disabled = !editor.canRedo;
  els.output.value = ok ? format(editor.state, outputFormat) : "";
  const row = analyze(editor.state);
  els.analysisOut.textContent = row;
  (els.analysisOut.closest(".analysis-bar") as HTMLElement)!.hidden = !row;
  els.copyAnalysis.disabled = !row;
  const checked = rows.reduce(
    (n, r) => n + r.slice(1).filter((v) => check(v) === "✅").length,
    0,
  );
  els.analysisSummary.textContent = !headers.length
    ? "—"
    : !rows.length
      ? "No rows"
      : `${rows.length} ${rows.length === 1 ? "row" : "rows"} · ${checked} checked`;
  els.status.textContent = !ok
    ? "No table"
    : `${rows.length} ${rows.length === 1 ? "row" : "rows"} × ${headers.length} ${headers.length === 1 ? "column" : "columns"} · ${{ markdown: "Markdown", json: "JSON", html: "HTML" }[outputFormat]}`;
  syncContext();
  if (focus && ok) {
    const sel =
      focus.kind === "row"
        ? `tbody tr[data-row="${focus.index}"]`
        : `thead th[data-col="${focus.index}"]`;
    els.host.querySelector<HTMLElement>(sel)?.focus({ preventScroll: true });
  }
}

// --- Inline edit ---

const editable = (el: EventTarget | null): HTMLElement | null =>
  el instanceof HTMLElement ? el.closest<HTMLElement>("[data-editable]") : null;
const cellText = (c: HTMLElement | null): HTMLElement | null =>
  c?.querySelector(".cell-text") ?? null;
const idx = (el: Element | null, key: "row" | "col", n: number): number => {
  if (!el || Number(el.getAttribute("data-v")) !== version) return -1;
  const v = Number(el.getAttribute(key === "row" ? "data-row" : "data-col"));
  return Number.isInteger(v) && v >= 0 && v < n ? v : -1;
};
export function commitActiveEdit(el: HTMLElement | null): boolean {
  const c = editable(el);
  if (!c || Number(c.getAttribute("data-v")) !== version) {
    if (c) pendingEdits.delete(c);
    return false;
  }
  const col = idx(c, "col", editor.state.headers.length);
  const value = cellText(c)?.textContent ?? "";
  let changed = false;
  if (c.dataset.editable === "header" && col >= 0) {
    changed = editor.setHeader(col, value);
    cellText(c)!.textContent = editor.state.headers[col] ?? "";
  } else if (c.dataset.editable === "cell") {
    const row = idx(c.closest("tr"), "row", editor.state.rows.length);
    if (row >= 0 && col >= 0) {
      changed = editor.setCell(row, col, value);
      cellText(c)!.textContent = editor.state.rows[row]?.[col] ?? "";
    }
  }
  pendingEdits.delete(c);
  if (changed) render();
  return changed;
}
function restoreEdit(el: HTMLElement | null): void {
  const c = editable(el);
  if (!c) return;
  const col = idx(c, "col", editor.state.headers.length);
  if (col < 0) return;
  if (c.dataset.editable === "header")
    cellText(c)!.textContent = editor.state.headers[col] ?? "";
  else {
    const row = idx(c.closest("tr"), "row", editor.state.rows.length);
    if (row >= 0)
      cellText(c)!.textContent = editor.state.rows[row]?.[col] ?? "";
  }
  pendingEdits.delete(c);
}
function syncContext(): void {
  els.host
    .querySelectorAll(".is-col, .is-row")
    .forEach((n) => n.classList.remove("is-col", "is-row"));
  const active = document.activeElement;
  const c =
    active instanceof HTMLElement && els.host.contains(active)
      ? editable(active)
      : null;
  if (!c) return;
  c.closest("tr")?.classList.add("is-row");
  const col = c.getAttribute("data-col");
  if (col != null)
    els.host
      .querySelectorAll(`[data-col="${col}"]`)
      .forEach((n) => n.classList.add("is-col"));
}

// --- Context menu ---

let menu: { target: Target; trigger: HTMLElement; back: HTMLElement } | null =
  null;
const menuItems = (): HTMLButtonElement[] => [
  ...els.menu.querySelectorAll<HTMLButtonElement>(".context-item"),
];
export function closeMenu(restore = false): void {
  if (els.menu.hidden) return;
  els.menu.hidden = true;
  menu?.trigger.classList.remove("is-anchor");
  menu?.trigger.closest("tr, th")?.classList.remove("is-anchor");
  const back = menu?.back;
  menu = null;
  if (restore && back instanceof HTMLElement)
    back.focus({ preventScroll: true });
}
function openMenu(target: Target, anchor: HTMLElement): void {
  const count =
    target.kind === "row"
      ? editor.state.rows.length
      : editor.state.headers.length;
  if (target.index < 0 || target.index >= count) return;
  const active = document.activeElement;
  const back =
    active instanceof HTMLElement && els.host.contains(active)
      ? active
      : ((anchor.querySelector<HTMLElement>(".cell-text") ??
          anchor) as HTMLElement);
  closeMenu();
  menu = { target, trigger: anchor, back };
  anchor.classList.add("is-anchor");
  anchor.closest("tr, th")?.classList.add("is-anchor");
  els.menu.setAttribute(
    "aria-label",
    target.kind === "row" ? "Row actions" : "Column actions",
  );
  menuItems().forEach((i) => {
    i.hidden = i.dataset.scope !== target.kind;
    i.disabled = false;
  });
  const prev = els.menu.querySelector<HTMLButtonElement>(
    `[data-action="move-prev"][data-scope="${target.kind}"]`,
  );
  const next = els.menu.querySelector<HTMLButtonElement>(
    `[data-action="move-next"][data-scope="${target.kind}"]`,
  );
  const del = els.menu.querySelector<HTMLButtonElement>(
    `[data-action="delete"][data-scope="${target.kind}"]`,
  );
  if (prev) prev.disabled = target.index <= 0;
  if (next) next.disabled = target.index >= count - 1;
  if (del) del.disabled = target.kind === "column" && count <= 1;
  els.menu.hidden = false;
  const r = anchor.getBoundingClientRect(),
    m = els.menu.getBoundingClientRect(),
    pad = 8;
  els.menu.style.left = `${Math.max(pad, Math.min(r.left, window.innerWidth - m.width - pad))}px`;
  let top = r.bottom + 4;
  if (top + m.height > window.innerHeight - pad)
    top = Math.max(pad, r.top - m.height - 4);
  els.menu.style.top = `${top}px`;
  menuItems()
    .find((i) => !i.hidden && !i.disabled)
    ?.focus({ preventScroll: true });
}
function menuTargetFor(
  el: HTMLElement | null,
): { target: Target; anchor: HTMLElement } | null {
  const th = el?.closest("thead th[data-col]");
  if (th)
    return {
      target: {
        kind: "column",
        index: idx(th, "col", editor.state.headers.length),
      },
      anchor: (el?.closest<HTMLElement>("[data-menu-trigger]") ??
        th) as HTMLElement,
    };
  const tr = el?.closest("tbody tr[data-row]");
  if (tr)
    return {
      target: { kind: "row", index: idx(tr, "row", editor.state.rows.length) },
      anchor: (el?.closest<HTMLElement>("[data-menu-trigger]") ??
        tr) as HTMLElement,
    };
  return null;
}
function runMenuAction(item: HTMLElement): void {
  if (!menu) return;
  const { target } = menu;
  const action = item.dataset.action;
  commitActiveEdit(document.activeElement as HTMLElement | null);
  closeMenu();
  if (editor.reorder) {
    notify("Exit reorder mode first.", "warning");
    return;
  }
  if (action === "delete") {
    const ok =
      target.kind === "row"
        ? editor.removeRow(target.index)
        : editor.removeColumn(target.index);
    if (ok) {
      render();
      notify(`${target.kind === "row" ? "Row" : "Column"} removed.`);
    } else
      notify(
        target.kind === "row"
          ? "No rows to remove."
          : "Keep at least one column.",
        "warning",
      );
    return;
  }
  const dir = action === "move-prev" ? -1 : 1;
  const to = target.index + dir;
  if (editor.move(target.kind, target.index, to)) {
    render(
      target.kind === "row"
        ? { kind: "row", index: to }
        : { kind: "column", index: to },
    );
    notify(
      `${target.kind === "row" ? "Row" : "Column"} moved ${target.kind === "row" ? (dir > 0 ? "down" : "up") : dir > 0 ? "right" : "left"}.`,
    );
  } else notify("Can't move there.", "warning");
}

// --- Drag reorder ---

let drag: { target: Target; el: HTMLElement; v: number } | null = null;
let dragRender: { focus: Target; msg: string } | null = null;
const clearDrop = (): void => {
  els.host
    .querySelectorAll(".drop-before, .drop-after")
    .forEach((n) => n.classList.remove("drop-before", "drop-after"));
  els.viewport.classList.remove("is-dragging");
};
const afterMid = (
  e: DragEvent,
  el: HTMLElement,
  kind: "row" | "column",
): boolean => {
  const b = el.getBoundingClientRect();
  return kind === "row"
    ? e.clientY >= b.top + b.height / 2 - 2
    : e.clientX >= b.left + b.width / 2 - 2;
};
function finishDrag(): void {
  const p = dragRender;
  drag = null;
  dragRender = null;
  if (p) {
    render(p.focus);
    notify(p.msg);
  }
}

// --- Column dialog ---

const defaults = {
  name: els.colName.value,
  marked: els.colMarked.value,
  unmarked: els.colUnmarked.value,
  create: els.colCreate.checked,
};
export function updateHint(): void {
  const names = splitNames(els.colMembers.value);
  const rows = editor.state.rows;
  if (!names.length) {
    els.colHint.textContent = "One name per line, or separate with commas.";
    els.colHint.classList.remove("is-warning");
    return;
  }
  const wanted = new Set(names.map(matchKey));
  const matched = rows.filter((r) => wanted.has(matchKey(r[0]))).length;
  const seen = new Set<string>();
  const unmatched: string[] = [];
  for (const n of names) {
    const k = matchKey(n);
    if (!k || seen.has(k)) continue;
    seen.add(k);
    if (!rows.some((r) => matchKey(r[0]) === k)) unmatched.push(n);
  }
  const list = (a: string[]) =>
    a.length <= 3
      ? a.join(", ")
      : `${a.slice(0, 3).join(", ")} and ${a.length - 3} more`;
  const parts = [
    `${matched} of ${rows.length} ${rows.length === 1 ? "row" : "rows"} matched`,
  ];
  if (unmatched.length)
    parts.push(
      els.colCreate.checked
        ? `${unmatched.length} ${unmatched.length === 1 ? "row" : "rows"} will be created`
        : `${unmatched.length} ${unmatched.length === 1 ? "name" : "names"} not found: ${list(unmatched)}`,
    );
  els.colHint.textContent = parts.join(" · ");
  els.colHint.classList.toggle(
    "is-warning",
    unmatched.length > 0 && !els.colCreate.checked,
  );
}
export function openDialog(): void {
  if (editor.reorder) {
    notify("Exit reorder mode first.", "warning");
    return;
  }
  els.colName.value = defaults.name;
  els.colMembers.value = "";
  els.colMarked.value = defaults.marked;
  els.colUnmarked.value = defaults.unmarked;
  els.colCreate.checked = defaults.create;
  updateHint();
  els.dialog.returnValue = "";
  els.dialog.showModal();
  els.colName.select();
}
function confirmDialog(): void {
  const header = els.colName.value.trim() || defaults.name;
  const result = editor.addColumn(header, {
    members: els.colMembers.value,
    marked: els.colMarked.value.trim(),
    unmarked: els.colUnmarked.value.trim(),
    createRows: els.colCreate.checked,
  });
  if (!result) {
    notify("Couldn't add column.", "warning");
    return;
  }
  render();
  const notes: string[] = [];
  if (result.created.length)
    notes.push(
      `${result.created.length} ${result.created.length === 1 ? "row" : "rows"} created`,
    );
  else if (result.unmatched.length)
    notes.push(
      `${result.unmatched.length} ${result.unmatched.length === 1 ? "name" : "names"} not found: ${result.unmatched.slice(0, 3).join(", ")}${result.unmatched.length > 3 ? ` and ${result.unmatched.length - 3} more` : ""}`,
    );
  notify(
    `Column "${header}" added${notes.length ? ` · ${notes.join(" · ")}` : ""}.`,
  );
}

// --- Wiring ---

export function bind(): void {
  els.viewport.addEventListener("input", (e) => {
    const c = editable(e.target);
    if (c) pendingEdits.add(c);
  });
  els.viewport.addEventListener("focusout", (e) => {
    commitActiveEdit(e.target as HTMLElement);
    queueMicrotask(syncContext);
  });
  els.viewport.addEventListener("focusin", syncContext);
  els.viewport.addEventListener("mousedown", (e) => {
    if (e.target instanceof Element && e.target.closest("[data-menu-trigger]"))
      e.preventDefault();
  });
  els.viewport.addEventListener("click", (e) => {
    const act =
      e.target instanceof Element
        ? (e.target.closest<HTMLElement>('[data-action="add-column"]') ??
          e.target.closest<HTMLElement>('[data-action="add-row"]'))
        : null;
    if (act) {
      e.preventDefault();
      if (act.dataset.action === "add-column") openDialog();
      else addRowFocused();
      return;
    }
    const t =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>("[data-menu-trigger]")
        : null;
    if (!t) return;
    e.preventDefault();
    if (!els.menu.hidden && menu?.trigger === t) {
      closeMenu();
      return;
    }
    const m = menuTargetFor(t);
    if (m) openMenu(m.target, t);
  });
  els.viewport.addEventListener("contextmenu", (e) => {
    const t =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>("[data-menu-trigger], .gutter")
        : null;
    if (!t || !els.host.contains(t)) return;
    e.preventDefault();
    if (!els.menu.hidden && menu?.trigger === t) return;
    const m = menuTargetFor(t);
    if (m) openMenu(m.target, t.closest("[data-menu-trigger]") ?? t);
  });
  els.viewport.addEventListener("keydown", (e) => {
    const t = e.target instanceof HTMLElement ? e.target : null;
    if (!t) return;
    const inlineAdd =
      t.closest<HTMLElement>('[data-action="add-column"]') ??
      t.closest<HTMLElement>('[data-action="add-row"]');
    if (inlineAdd && (e.key === "Enter" || e.key === " ")) {
      e.preventDefault();
      if (inlineAdd.dataset.action === "add-column") openDialog();
      else addRowFocused();
      return;
    }
    const c = editable(t);
    if (c && e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      commitActiveEdit(c);
      cellText(c)?.blur();
      return;
    }
    if (c && e.key === "Escape") {
      e.preventDefault();
      restoreEdit(c);
      cellText(c)?.blur();
      notify("Canceled.", "info");
      return;
    }
    if (c && (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10"))) {
      e.preventDefault();
      const m = menuTargetFor(c);
      if (m) openMenu(m.target, cellText(c) ?? c);
      return;
    }
    if (!editor.reorder || !e.altKey) return;
    const th = t.closest("thead th[data-col]");
    if (th && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const from = idx(th, "col", editor.state.headers.length),
        to = from + (e.key === "ArrowLeft" ? -1 : 1);
      if (from >= 0 && editor.move("column", from, to)) {
        e.preventDefault();
        render({ kind: "column", index: to });
        notify("Column reordered.");
      }
      return;
    }
    const tr = t.closest("tbody tr[data-row]");
    if (tr && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      const from = idx(tr, "row", editor.state.rows.length),
        to = from + (e.key === "ArrowUp" ? -1 : 1);
      if (from >= 0 && editor.move("row", from, to)) {
        e.preventDefault();
        render({ kind: "row", index: to });
        notify("Row reordered.");
      }
    }
  });
  els.viewport.addEventListener("dragstart", (e) => {
    if (!editor.reorder) return;
    const src =
      e.target instanceof Element
        ? e.target.closest<HTMLElement>("thead th, tbody tr")
        : null;
    if (!src || !els.host.contains(src)) return;
    const kind: "row" | "column" = src.matches("thead th") ? "column" : "row";
    const index = idx(
      src,
      kind === "row" ? "row" : "col",
      kind === "row" ? editor.state.rows.length : editor.state.headers.length,
    );
    if (index < 0) return;
    drag = { target: { kind, index }, el: src, v: version };
    src.classList.add("dragging");
    els.viewport.classList.add("is-dragging");
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", `${kind}:${index}`);
    }
  });
  els.viewport.addEventListener("dragover", (e) => {
    if (!drag || drag.v !== version) return;
    const sel = drag.target.kind === "row" ? "tbody tr" : "thead th";
    const target =
      e.target instanceof Element ? e.target.closest<HTMLElement>(sel) : null;
    if (
      !target ||
      target === drag.el ||
      Number(target.getAttribute("data-v")) !== version
    )
      return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
    clearDrop();
    els.viewport.classList.add("is-dragging");
    target.classList.add(
      afterMid(e, target, drag.target.kind) ? "drop-after" : "drop-before",
    );
  });
  els.viewport.addEventListener("drop", (e) => {
    if (!drag || drag.v !== version) return;
    const sel = drag.target.kind === "row" ? "tbody tr" : "thead th";
    const target =
      e.target instanceof Element ? e.target.closest<HTMLElement>(sel) : null;
    if (!target) return;
    e.preventDefault();
    e.stopPropagation();
    const from = idx(
      drag.el,
      drag.target.kind === "row" ? "row" : "col",
      drag.target.kind === "row"
        ? editor.state.rows.length
        : editor.state.headers.length,
    );
    const at = idx(
      target,
      drag.target.kind === "row" ? "row" : "col",
      drag.target.kind === "row"
        ? editor.state.rows.length
        : editor.state.headers.length,
    );
    if (from >= 0 && at >= 0 && from !== at) {
      let insert = at + (afterMid(e, target, drag.target.kind) ? 1 : 0);
      if (from < insert) insert--;
      const to = Math.max(
        0,
        Math.min(
          (drag.target.kind === "row"
            ? editor.state.rows.length
            : editor.state.headers.length) - 1,
          insert,
        ),
      );
      if (editor.move(drag.target.kind, from, to)) {
        dragRender = {
          focus: { kind: drag.target.kind, index: to },
          msg:
            drag.target.kind === "row" ? "Row reordered." : "Column reordered.",
        };
        const p = dragRender;
        window.setTimeout(() => {
          if (dragRender === p) finishDrag();
        }, 250);
      }
    }
    clearDrop();
  });
  document.addEventListener("dragend", (e) => {
    if (e.target instanceof Element)
      e.target.closest("thead th, tbody tr")?.classList.remove("dragging");
    clearDrop();
    finishDrag();
  });

  els.menu.addEventListener("click", (e) => {
    const i =
      e.target instanceof Element
        ? e.target.closest<HTMLButtonElement>(".context-item")
        : null;
    if (i && !i.disabled) runMenuAction(i);
  });
  els.menu.addEventListener("keydown", (e) => {
    const items = menuItems().filter((i) => !i.hidden && !i.disabled);
    const cur = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      items[
        (cur + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length
      ]?.focus({ preventScroll: true });
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus({ preventScroll: true });
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus({ preventScroll: true });
    } else if (e.key === "Tab") closeMenu();
  });
  document.addEventListener("pointerdown", (e) => {
    if (
      !els.menu.hidden &&
      !(
        e.target instanceof Element &&
        e.target.closest("#contextMenu, [data-menu-trigger], .gutter")
      )
    )
      closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (!els.menu.hidden && e.key === "Escape") {
      e.preventDefault();
      closeMenu(true);
    }
  });
  window.addEventListener("resize", () => closeMenu());
  document.addEventListener("scroll", () => closeMenu(), true);

  els.colMembers.addEventListener("input", updateHint);
  els.colCreate.addEventListener("change", updateHint);
  els.colCancel.addEventListener("click", () => els.dialog.close());
  els.dialog.addEventListener("close", () => {
    if (els.dialog.returnValue === "confirm") confirmDialog();
  });
  els.dialog.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      e.stopPropagation();
      els.dialog.close("confirm");
    }
  });
}

export function addRowFocused(): void {
  if (editor.reorder) {
    notify("Exit reorder mode first.", "warning");
    return;
  }
  if (!editor.addRow()) {
    notify("Add a header first.", "warning");
    return;
  }
  const last = editor.state.rows.length - 1;
  render({ kind: "row", index: last });
  notify("Row added.");
}

export function toggleReorder(): void {
  if (editor.isEmpty) {
    notify("Import a table first.", "warning");
    return;
  }
  editor.reorder = !editor.reorder;
  render(editor.reorder ? { kind: "column", index: 0 } : undefined);
  notify(
    editor.reorder
      ? "Drag to reorder. Alt + arrows works too."
      : "Reorder off.",
  );
}
export function runAction(
  fn: () => boolean,
  message: string,
  failure: string,
): void {
  if (editor.reorder) {
    notify("Exit reorder mode first.", "warning");
    return;
  }
  if (fn()) {
    render();
    notify(message);
  } else notify(failure, "warning");
}
export function scheduleParse(): void {
  window.clearTimeout(parseTimer);
  parseTimer = window.setTimeout(() => {
    const v = els.source.value.trim();
    if (!v) return;
    try {
      if (editor.load(parse(v))) {
        editor.reorder = false;
        render();
      }
    } catch {
      /* typing */
    }
  }, 420);
}
export { parse };
