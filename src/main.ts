// Entry: wire controls, shortcuts, and the service worker.
import "./ui.css";
import {
  bind,
  clearParseTimer,
  commitActiveEdit,
  copyText,
  editor,
  els,
  flash,
  hasPendingEdits,
  initSidebar,
  initTheme,
  notify,
  openDialog,
  parse,
  render,
  renderIcons,
  restoreState,
  runAction,
  scheduleParse,
  setFormat,
  setSidebar,
  setTheme,
  toggleReorder,
} from "./ui.js";
import type { Format } from "./table.js";

renderIcons();
initTheme();
initSidebar();

async function importSource(): Promise<void> {
  const value = els.source.value.trim();
  if (!value) {
    notify("Paste a table first.", "warning");
    return;
  }
  clearParseTimer();
  els.parse.disabled = true;
  els.parse.classList.add("is-loading");
  els.viewport.setAttribute("aria-busy", "true");
  try {
    await new Promise((r) => window.setTimeout(r, 0));
    editor.reorder = false;
    editor.load(parse(value));
    render();
    const n = editor.state.rows.length;
    notify(n > 0 ? `Imported ${n} ${n === 1 ? "row" : "rows"}.` : "Imported.");
  } catch (e) {
    notify(
      e instanceof Error ? e.message : "Couldn't parse this table.",
      "error",
      5000,
    );
  } finally {
    els.parse.disabled = false;
    els.parse.classList.remove("is-loading");
    els.viewport.setAttribute("aria-busy", "false");
  }
}
async function copyOutput(): Promise<void> {
  if (!els.output.value) {
    notify("Nothing to copy yet.", "warning");
    return;
  }
  const ok = await copyText(els.output.value);
  flash(els.copy, ok);
  notify(
    ok ? "Copied." : "Copy failed. Select the output and copy manually.",
    ok ? "success" : "error",
    4500,
  );
}
async function copyAnalysis(): Promise<void> {
  const v = els.analysisOut.textContent ?? "";
  if (!v) {
    notify("No data to analyze.", "warning");
    return;
  }
  const ok = await copyText(v);
  flash(els.copyAnalysis, ok);
  notify(ok ? "Copied." : "Copy failed.", ok ? "success" : "error", 4500);
}
function clearAll(): void {
  if (
    (els.source.value.trim() || !editor.isEmpty || els.output.value.trim()) &&
    !window.confirm("Clear everything?")
  )
    return;
  clearParseTimer();
  els.source.value = "";
  editor.clear();
  els.format.value = "markdown";
  setFormat("markdown");
  els.analysis.open = false;
  render();
  notify("Cleared.");
}
function undo(): void {
  if (document.activeElement instanceof HTMLElement)
    commitActiveEdit(document.activeElement);
  if (editor.undo()) {
    editor.reorder = false;
    render();
    notify("Undone.", "info");
  } else notify("Nothing to undo.", "warning");
}
function redo(): void {
  if (document.activeElement instanceof HTMLElement)
    commitActiveEdit(document.activeElement);
  if (editor.redo()) {
    editor.reorder = false;
    render();
    notify("Redone.", "info");
  } else notify("Nothing to redo.", "warning");
}

els.themeToggle.addEventListener("click", () =>
  setTheme(
    document.documentElement.dataset.theme === "dark" ? "light" : "dark",
  ),
);
els.sidebarToggle.addEventListener("click", () => {
  const willOpen = document
    .querySelector(".app-shell")!
    .classList.contains("sidebar-collapsed");
  setSidebar(willOpen);
});
els.undo.addEventListener("click", undo);
els.redo.addEventListener("click", redo);
els.parse.addEventListener("click", importSource);
els.clear.addEventListener("click", clearAll);
els.copy.addEventListener("click", copyOutput);
els.copyAnalysis.addEventListener("click", copyAnalysis);
els.source.addEventListener("input", scheduleParse);
els.format.addEventListener("change", () => {
  setFormat(
    (["markdown", "json", "html"] as Format[]).includes(
      els.format.value as Format,
    )
      ? (els.format.value as Format)
      : "markdown",
  );
  render();
});
els.analyzeBtn.addEventListener("click", () => {
  els.analysis.open = true;
  render();
  els.analysis.scrollIntoView({ block: "nearest" });
  notify(
    !editor.isValid || !editor.state.rows.length
      ? "No data to analyze."
      : "Analyzed.",
    !editor.isValid || !editor.state.rows.length ? "warning" : "success",
  );
});
els.sort.addEventListener("click", () =>
  runAction(() => editor.sort(), "Sorted.", "Need at least 2 rows to sort."),
);
els.reorder.addEventListener("click", toggleReorder);
els.addColumn.addEventListener("click", openDialog);
els.emptyImport.addEventListener("click", () => {
  els.source.focus();
  els.source.scrollIntoView({ block: "nearest" });
});
els.addRow.addEventListener("click", () =>
  runAction(() => editor.addRow(), "Row added.", "Add a header first."),
);

document.addEventListener("keydown", (e) => {
  if (els.dialog.open || !(e.ctrlKey || e.metaKey) || e.altKey) return;
  const key = e.key.toLowerCase();
  const inSource = document.activeElement === els.source;
  if (key === "b") {
    e.preventDefault();
    const willOpen = document
      .querySelector(".app-shell")!
      .classList.contains("sidebar-collapsed");
    setSidebar(willOpen);
  } else if (key === "z" && !e.shiftKey && !inSource) {
    e.preventDefault();
    undo();
  } else if ((key === "z" && e.shiftKey) || key === "y") {
    if (inSource) return;
    e.preventDefault();
    redo();
  } else if (key === "enter") {
    e.preventDefault();
    void importSource();
  } else if (key === "c" && e.shiftKey) {
    e.preventDefault();
    void copyOutput();
  }
});
window.addEventListener("beforeunload", (e) => {
  if (!editor.isEmpty || hasPendingEdits()) {
    e.preventDefault();
    e.returnValue = "";
  }
});

const restored = restoreState();
bind();
render();
if (restored) notify("Table restored.", "info");

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener(
    "load",
    () => {
      navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}sw.js`)
        .catch(() => notify("Offline mode unavailable.", "warning", 5000));
    },
    { once: true },
  );
}
