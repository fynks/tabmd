// Runtime smoke check for src/main.ts inside happy-dom. Not part of the test
// suite; run with: bun scripts/smoke-main.ts
import { Window } from "happy-dom";

const window = new Window({ url: "https://tabmd.local/" });
const { document } = window;

// Minimal globals so main.ts can initialize.
for (const key of [
  "document",
  "window",
  "HTMLElement",
  "SVGElement",
  "Element",
  "Node",
  "getSelection",
  "DOMParser",
  "navigator",
  "localStorage",
  "customElements",
  "MutationObserver",
]) {
  if (!(key in globalThis) && key in window)
    (globalThis as Record<string, unknown>)[key] = (
      window as unknown as Record<string, unknown>
    )[key];
}
(globalThis as Record<string, unknown>).window = window;
(globalThis as Record<string, unknown>).document = document;

const errors: string[] = [];
window.addEventListener("error", (event) => {
  const e = event as unknown as { message?: string; error?: unknown };
  errors.push(String(e.message || e.error));
});

// Build the static markup from index.html (script/style ignored).
const html = await Bun.file(new URL("../index.html", import.meta.url)).text();
const body =
  html.match(/<body>([\s\S]*)<\/body>/)?.[1] ??
  "".replace(/<script[\s\S]*?<\/script>/g, "").replace(/<link[\s\S]*?>/g, "");
document.body.innerHTML = body;

await import("../src/main.js");

const assert = (condition: boolean, label: string): void => {
  if (condition) console.log(`ok - ${label}`);
  else {
    console.error(`FAIL - ${label}`);
    process.exitCode = 1;
  }
};

// happy-dom types differ from the DOM lib; cast query results through unknown.
const el = (selector: string): HTMLElement =>
  document.querySelector(selector) as unknown as HTMLElement;
const input = (selector: string): HTMLInputElement =>
  document.querySelector(selector) as unknown as HTMLInputElement;
const area = (selector: string): HTMLTextAreaElement =>
  document.querySelector(selector) as unknown as HTMLTextAreaElement;
const fire = (target: HTMLElement, type: string): void => {
  target.dispatchEvent(
    new window.Event(type, { bubbles: true }) as unknown as Event,
  );
};
const click = (target: HTMLElement): void => {
  target.dispatchEvent(
    new window.MouseEvent("click", {
      bubbles: true,
      cancelable: true,
    }) as unknown as MouseEvent,
  );
};
const key = (target: HTMLElement, k: string): void => {
  target.dispatchEvent(
    new window.KeyboardEvent("keydown", {
      key: k,
      bubbles: true,
      cancelable: true,
    }) as unknown as KeyboardEvent,
  );
};
const focusOut = (target: HTMLElement): void => {
  target.dispatchEvent(
    new window.FocusEvent("focusout", {
      bubbles: true,
    }) as unknown as FocusEvent,
  );
};
const tx = (selector: string): string => el(selector).textContent ?? "";
const va = (selector: string): string => area(selector).value;

// --- Icon placeholders are replaced by real SVGs.
assert(
  document.querySelectorAll("i[data-lucide]").length === 0,
  "all icon placeholders rendered",
);
assert(
  document.querySelectorAll("svg.lucide").length === 0,
  "no lucide runtime classes needed",
);
assert(
  document.querySelectorAll(".button svg, .icon-button svg").length > 5,
  "buttons carry inline SVG icons",
);
assert(
  el(".theme-icon-light").tagName.toLowerCase() === "svg",
  "theme icons become SVGs",
);

// --- Sidebar toggle collapses the sidebar for full-width editing.
assert(
  !el(".app-shell").classList.contains("sidebar-collapsed"),
  "sidebar open by default",
);
click(el("#sidebarToggle"));
assert(
  el(".app-shell").classList.contains("sidebar-collapsed"),
  "sidebar collapses on toggle",
);
click(el("#sidebarToggle"));
assert(
  !el(".app-shell").classList.contains("sidebar-collapsed"),
  "sidebar reopens on second toggle",
);

// --- Initial render: empty state visible.
assert(!el("#emptyState").hidden, "empty state visible before data");
assert(!!el("#tableHost").hidden, "table host hidden before data");
assert(tx("#tableStatus") === "No table", 'status reads "No table"');

// --- Import a Markdown table.
input("#input").value =
  "| Name | Done |\n| :--- | :---: |\n| Ada | yes |\n| Lin | no |";
click(el("#parseBtn"));
await new Promise((resolve) => window.setTimeout(resolve, 30));

assert(!!el("#emptyState").hidden, "empty state hides after import");
assert(!el("#tableHost").hidden, "table host shows after import");
assert(
  document.querySelectorAll(".data-table tbody tr:not(.add-row-tr)").length ===
    2,
  "two body rows rendered",
);
assert(
  document.querySelectorAll(".data-table .gutter").length === 3,
  "gutter cells rendered (head + rows)",
);
assert(
  document.querySelectorAll('.data-table .cell-text[contenteditable="true"]')
    .length === 6,
  "editable spans for 2 headers + 4 cells",
);
assert(
  /2 rows × 2 columns · Markdown/.test(tx("#tableStatus")),
  `status line: ${tx("#tableStatus")}`,
);

// --- Inline add-column and add-row triggers are present.
assert(
  document.querySelectorAll(".add-col-th").length === 1,
  "inline add-column trigger rendered",
);
assert(
  document.querySelectorAll(".add-row-tr").length === 1,
  "inline add-row trigger rendered",
);

// --- Analysis shows one copyable Markdown total row (one ✅ = 1).
assert(
  tx("#analysisOutput") === "| **Total** = 2 | **1/2** |",
  `analysis row: ${tx("#analysisOutput")}`,
);
assert(
  !(el("#analysisOutput").closest(".analysis-bar") as HTMLElement).hidden,
  "analysis row bar visible",
);
assert(
  !(el("#copyAnalysisBtn") as HTMLButtonElement).disabled,
  "analysis copy button enabled",
);

// --- Inline edit commits.
const firstCell = el('.data-table tbody td[data-col="0"] .cell-text');
firstCell.textContent = "Grace";
fire(firstCell, "input");
firstCell.blur();
// focusout handler commits.
focusOut(firstCell);
assert(/Grace/.test(va("#output")), "inline edit committed to output");

// --- Undo restores.
click(el("#undoBtn"));
assert(/Ada/.test(va("#output")), "undo restored previous value");
click(el("#redoBtn"));
assert(/Grace/.test(va("#output")), "redo reapplied edit");

// --- Context menu: column scope.
click(el('.data-table thead th[data-col="1"] [data-menu-trigger="column"]'));
assert(!el("#contextMenu").hidden, "context menu opens from header trigger");
assert(
  el("#contextMenu").getAttribute("aria-label") === "Column actions",
  "menu labelled for column",
);
const visibleItems = [
  ...document.querySelectorAll("#contextMenu .context-item"),
]
  .map((item) => item as unknown as HTMLElement)
  .filter((item) => !item.hidden);
assert(
  visibleItems.length === 3,
  `column menu shows 3 items (got ${visibleItems.length})`,
);
assert(
  [...document.querySelectorAll('#contextMenu .context-item[data-scope="row"]')]
    .map((item) => item as unknown as HTMLElement)
    .every((item) => !!item.hidden),
  "row items hidden in column menu",
);
key(el("#contextMenu"), "Escape");
assert(!!el("#contextMenu").hidden, "Escape closes context menu");

// --- Context menu: row scope + delete.
click(
  el('.data-table tbody tr[data-row="1"] .gutter [data-menu-trigger="row"]'),
);
assert(
  el("#contextMenu").getAttribute("aria-label") === "Row actions",
  "menu labelled for row",
);
click(el('#contextMenu [data-action="delete"][data-scope="row"]'));
assert(
  document.querySelectorAll(".data-table tbody tr:not(.add-row-tr)").length ===
    1,
  "row deleted from table",
);
assert(
  /1 row × 2 columns/.test(tx("#tableStatus")),
  `status after delete: ${tx("#tableStatus")}`,
);

// --- Add column dialog + live match hint (names match the first column).
click(el("#addColumnBtn"));
assert(
  (el("#columnDialog") as HTMLDialogElement).open ?? true,
  "column dialog opens",
);
input("#columnMembers").value = "Grace, Nobody";
fire(input("#columnMembers"), "input");
assert(
  /1 of 1 rows? matched/.test(tx("#columnMatchHint")),
  `match hint: ${tx("#columnMatchHint")}`,
);
assert(
  /not found: Nobody/.test(tx("#columnMatchHint")),
  `unmatched named in hint: ${tx("#columnMatchHint")}`,
);
const createRows = input("#columnCreateRows");
createRows.checked = true;
fire(createRows, "change");
assert(
  /1 row will be created/.test(tx("#columnMatchHint")),
  `created hint: ${tx("#columnMatchHint")}`,
);

// Confirm the dialog the way the form does.
(el("#columnDialog") as HTMLDialogElement).close("confirm");
await new Promise((resolve) => window.setTimeout(resolve, 10));
assert(
  document.querySelectorAll(".data-table thead th[data-col]").length === 3,
  "column added via dialog",
);
assert(
  /Column "New Column" added/.test(tx("#notification")),
  `notify: ${tx("#notification")}`,
);
assert(
  /✓/.test(tx("#notification")) || !!el("#notification .toast-icon"),
  "success notification carries check icon",
);

// --- Move column left from the menu.
click(el('.data-table thead th[data-col="1"] [data-menu-trigger="column"]'));
click(el('#contextMenu [data-action="move-prev"][data-scope="column"]'));
assert(!!el("#contextMenu").hidden, "menu closes after action");
assert(
  va("#output").split("\n")[0] === "| Done | Name | New Column |",
  `column order swapped: ${va("#output").split("\n")[0]}`,
);

// --- Analysis + output format switch updates status.
input("#outputFormat").value = "json";
fire(input("#outputFormat"), "change");
assert(
  /JSON/.test(tx("#tableStatus")),
  `status shows format: ${tx("#tableStatus")}`,
);
assert(/^\{/.test(va("#output")), "JSON output generated");

// --- State persists to localStorage so a refresh restores it.
const stored = (
  window as unknown as { localStorage: Storage }
).localStorage.getItem("tabmd:state");
assert(
  !!stored && stored!.includes('"headers"'),
  "table state saved to localStorage",
);
assert(stored!.includes('"json"'), "output format saved to localStorage");

// --- Clear all returns to empty state and updates storage.
(window as unknown as { confirm: () => boolean }).confirm = () => true;
(window as unknown as { confirm: () => boolean }).confirm = () => true;
click(el("#clearBtn"));
assert(!el("#emptyState").hidden, "empty state returns after clear");
assert(tx("#tableStatus") === "No table", "status resets");
assert(tx("#analysisOutput") === "", "analysis row cleared");
assert(
  !!(el("#analysisOutput").closest(".analysis-bar") as HTMLElement).hidden,
  "analysis row bar hidden when empty",
);

assert(
  errors.length === 0,
  `no runtime errors (${errors.join("; ") || "none"})`,
);
console.log(process.exitCode ? "SMOKE FAILED" : "SMOKE PASSED");
