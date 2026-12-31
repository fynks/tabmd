// Core table model: parse, format, analyze, and edit. No DOM except HTML parsing.
export type Alignment = "left" | "center" | "right";
export type Format = "markdown" | "json" | "html";
export type Table = {
  headers: string[];
  alignments: Alignment[];
  rows: string[][];
};
export type Target =
  { kind: "row"; index: number } | { kind: "column"; index: number };

const CHECKED = new Set(["yes", "true", "y", "✅", "✔️", "✔", "✓"]);
const UNCHECKED = new Set(["no", "false", "n", "❌", "✖️", "✖", "✗", "×"]);
const ALIGN_MD: Record<Alignment, string> = {
  left: ":---",
  center: ":---:",
  right: "---:",
};
const LABEL = "Service Name";

const str = (v: unknown): string => String(v ?? "");
export const escapeHtml = (v: unknown): string =>
  str(v)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
export const isChecked = (v: unknown): boolean =>
  CHECKED.has(str(v).trim().toLowerCase()) || CHECKED.has(str(v).trim());
export const check = (v: unknown): string =>
  isChecked(v)
    ? "✅"
    : UNCHECKED.has(str(v).trim().toLowerCase()) || UNCHECKED.has(str(v).trim())
      ? "❌"
      : str(v);
export const matchKey = (v: unknown): string =>
  str(v).replace(/\*\*/g, "").trim().toLowerCase();
export const splitNames = (input: string): string[] =>
  input
    .split(/[\n,;]/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Pad/truncate to a rectangle, normalize check values, default alignment to left. */
export function normalize(input: Partial<Table> = {}): Table {
  const headers = Array.isArray(input.headers) ? input.headers.map(str) : [];
  const alignments: Alignment[] = headers.map((_, i) => {
    const a = input.alignments?.[i];
    return a === "center" || a === "right" ? a : "left";
  });
  const rows = Array.isArray(input.rows)
    ? input.rows.map((r) => {
        const row = Array.isArray(r)
          ? r.map(check).slice(0, headers.length)
          : [];
        while (row.length < headers.length) row.push("");
        return row;
      })
    : [];
  return { headers, alignments, rows };
}

const clone = (t: Table): Table => ({
  headers: [...t.headers],
  alignments: [...t.alignments],
  rows: t.rows.map((r) => [...r]),
});

/** Short-circuiting structural equality — avoids JSON.stringify on every commit. */
const sameTable = (a: Table, b: Table | undefined): boolean => {
  if (
    !b ||
    a.headers.length !== b.headers.length ||
    a.rows.length !== b.rows.length
  )
    return false;
  for (let i = 0; i < a.headers.length; i++) {
    const h = a.headers[i],
      al = a.alignments[i],
      bn = b.headers[i],
      ba = b.alignments[i];
    if (h !== bn || al !== ba) return false;
  }
  for (let i = 0; i < a.rows.length; i++) {
    const r = a.rows[i]!,
      s = b.rows[i]!;
    if (r.length !== s.length) return false;
    for (let j = 0; j < r.length; j++) if (r[j] !== s[j]) return false;
  }
  return true;
};

// --- Parsing ---

function mdRow(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  for (let i = 0; i < line.length; i++) {
    if (line[i] === "\\" && line[i + 1] === "|") {
      cell += "|";
      i++;
    } else if (line[i] === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += line[i];
  }
  cells.push(cell.trim());
  if (cells.length > 1 && cells[0] === "") cells.shift();
  if (cells.length > 1 && cells.at(-1) === "") cells.pop();
  return cells;
}
const isSep = (line: string): boolean => {
  const c = mdRow(line);
  return c.length > 0 && c.every((x) => /^:?-+:?$/.test(x));
};

function parseMarkdown(input: string): Table {
  const lines = input
    .trim()
    .split(/\r?\n/)
    .filter((l) => l.trim());
  if (lines.length < 2)
    throw new Error("Markdown table needs a header and separator row");
  const headers = mdRow(lines[0]!);
  const seps = mdRow(lines[1]!);
  if (headers.length !== seps.length)
    throw new Error(
      "Header and separator must have the same number of columns",
    );
  if (!isSep(lines[1]!))
    throw new Error("Second row must be Markdown separators");
  const alignments = seps.map((s): Alignment =>
    s.startsWith(":") && s.endsWith(":")
      ? "center"
      : s.endsWith(":")
        ? "right"
        : "left",
  );
  return normalize({ headers, alignments, rows: lines.slice(2).map(mdRow) });
}

function parseHtml(input: string): Table {
  if (typeof DOMParser !== "function")
    throw new Error("This browser has no HTML parser");
  const doc = new DOMParser().parseFromString(input, "text/html");
  const table = doc.querySelector("table");
  if (!table) throw new Error("No table found in HTML");
  const rows = [...table.querySelectorAll("tr")].filter(
    (r) => r.closest("table") === table,
  );
  const cells = (r: Element) =>
    [...r.children].filter((c) => c.tagName === "TH" || c.tagName === "TD");
  const align = (c: Element): Alignment => {
    const t = (
      (c as HTMLElement).style?.textAlign ||
      c.getAttribute("align") ||
      ""
    ).toLowerCase();
    return c.classList.contains("text-center") || t === "center"
      ? "center"
      : c.classList.contains("text-right") || t === "right"
        ? "right"
        : "left";
  };
  const expand = (r: Element, withAlign: boolean) => {
    const values: string[] = [];
    const alignments: Alignment[] = [];
    for (const c of cells(r)) {
      const span = Math.min(
        Math.max(Number.parseInt(c.getAttribute("colspan") || "1", 10) || 1, 1),
        1000,
      );
      for (let i = 0; i < span; i++) {
        values.push(i === 0 ? (c.textContent?.trim() ?? "") : "");
        if (withAlign) alignments.push(align(c));
      }
    }
    return { values, alignments };
  };
  const headRow =
    table.querySelector("thead tr") ??
    rows.find((r) => cells(r).some((c) => c.tagName === "TH")) ??
    rows[0];
  if (!headRow) throw new Error("No header row in HTML table");
  const head = expand(headRow, true);
  if (!head.values.length) throw new Error("No headers in HTML table");
  const body = [...table.querySelectorAll("tbody tr")].filter(
    (r) => r.closest("table") === table && r !== headRow,
  );
  const data = body.length ? body : rows.filter((r) => r !== headRow);
  return normalize({
    headers: head.values,
    alignments: head.alignments,
    rows: data.map((r) => expand(r, false).values),
  });
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const jsonCell = (v: unknown): string =>
  v == null
    ? ""
    : isObj(v) || Array.isArray(v)
      ? JSON.stringify(v)
      : check(String(v));
const keysOf = (objs: Record<string, unknown>[]): string[] => [
  ...new Set(objs.flatMap(Object.keys)),
];

function parseJson(input: string): Table {
  let data: unknown;
  try {
    data = JSON.parse(input);
  } catch (e) {
    throw new Error(
      `Invalid JSON: ${e instanceof Error ? e.message : String(e)}`,
      { cause: e },
    );
  }
  if (Array.isArray(data)) {
    if (!data.length)
      throw new Error("JSON array needs at least one row object");
    if (!data.every(isObj))
      throw new Error("Every entry in a JSON row array must be an object");
    const headers = keysOf(data);
    if (!headers.length)
      throw new Error("JSON row objects have no keys for headers");
    return normalize({
      headers,
      rows: data.map((o) => headers.map((h) => jsonCell(o[h]))),
    });
  }
  if (isObj(data)) {
    const keys = Object.keys(data);
    if (!keys.length) throw new Error("JSON object needs at least one entry");
    if (keys.every((k) => isObj(data[k]))) {
      const headers = [
        LABEL,
        ...keysOf(keys.map((k) => data[k] as Record<string, unknown>)),
      ];
      return normalize({
        headers,
        rows: keys.map((k) => [
          k,
          ...headers
            .slice(1)
            .map((h) => jsonCell((data[k] as Record<string, unknown>)[h])),
        ]),
      });
    }
    return normalize({
      headers: ["Key", "Value"],
      rows: keys.map((k) => [k, jsonCell(data[k])]),
    });
  }
  throw new Error("JSON must be an object or an array of row objects");
}

export function parse(input: string): Table {
  const value = input.trim();
  if (!value) throw new Error("Paste a Markdown, HTML, or JSON table");
  if (/<table[\s>]/i.test(value)) return parseHtml(value);
  if (/^[{[]/.test(value)) return parseJson(value);
  const lines = value.split(/\r?\n/).filter((l) => l.trim());
  if (
    lines.length >= 2 &&
    lines.some((l) => l.includes("|")) &&
    isSep(lines[1]!)
  )
    return parseMarkdown(value);
  throw new Error("Not a valid HTML, JSON, or Markdown table");
}

// --- Formatting ---

export function format(table: Table, fmt: Format): string {
  const t = normalize(table);
  if (fmt === "json") {
    const out: Record<string, Record<string, string>> = {};
    for (const row of t.rows) {
      const key = row[0]?.replace(/\*\*/g, "");
      if (!key) continue;
      out[key] = Object.fromEntries(
        t.headers.slice(1).map((h, i) => [
          h.replace(/\*\*/g, ""),
          isChecked(row[i + 1])
            ? "✅"
            : UNCHECKED.has(
                  str(row[i + 1] ?? "")
                    .trim()
                    .toLowerCase(),
                )
              ? "❌"
              : (row[i + 1] ?? ""),
        ]),
      );
    }
    return JSON.stringify(out, null, 2);
  }
  if (fmt === "html") {
    const cls = (a: Alignment) => (a === "left" ? "" : ` class="text-${a}"`);
    const head = t.headers
      .map(
        (h, i) => `<th${cls(t.alignments[i] ?? "left")}>${escapeHtml(h)}</th>`,
      )
      .join("");
    const body = t.rows
      .map(
        (r) =>
          `<tr>${r.map((v, i) => `<td${cls(t.alignments[i] ?? "left")}>${escapeHtml(check(v))}</td>`).join("")}</tr>`,
      )
      .join("\n");
    return `<table>\n<thead>\n<tr>${head}</tr>\n</thead>\n<tbody>\n${body}\n</tbody>\n</table>`;
  }
  return [
    `| ${t.headers.join(" | ")} |`,
    `| ${t.alignments.map((a) => ALIGN_MD[a]).join(" | ")} |`,
    ...t.rows.map((r) => `| ${r.map(check).join(" | ")} |`),
  ].join("\n");
}

/** One copyable Markdown total row: `| **Total** = N | **c/N** | … |` (✅ counts as 1). */
export function analyze(table: Table): string {
  const t = normalize(table);
  if (!t.rows.length || !t.headers.length) return "";
  const total = t.rows.length;
  const counts = t.headers
    .slice(1)
    .map((_, i) =>
      t.rows.reduce((n, r) => n + (isChecked(r[i + 1]) ? 1 : 0), 0),
    );
  return (
    `| **Total** = ${total} |` +
    counts.map((c) => ` **${c}/${total}** |`).join("")
  );
}

// --- Editor: state + history in one class ---

export type CheckColumnResult = { created: string[]; unmatched: string[] };

export class Editor {
  state: Table;
  reorder = false;
  #history: Table[] = [];
  #index = 0;
  #onChange: (() => void) | undefined;

  constructor(initial: Partial<Table> = {}, onChange?: () => void) {
    this.state = normalize(initial);
    this.#history = [clone(this.state)];
    this.#onChange = onChange;
  }
  /** Subscribe to state changes (called after every real mutation). */
  set onChange(fn: (() => void) | undefined) {
    this.#onChange = fn;
  }
  get canUndo(): boolean {
    return this.#index > 0;
  }
  get canRedo(): boolean {
    return this.#index < this.#history.length - 1;
  }
  get isEmpty(): boolean {
    return !this.state.headers.length && !this.state.rows.length;
  }
  get isValid(): boolean {
    return (
      this.state.headers.length > 0 &&
      this.state.alignments.length === this.state.headers.length
    );
  }

  #commit(next: Table): boolean {
    const t = normalize(next);
    if (sameTable(t, this.#history[this.#index])) return false;
    this.#history = this.#history.slice(0, this.#index + 1);
    this.#history.push(t);
    if (this.#history.length > 51) this.#history.shift();
    this.#index = this.#history.length - 1;
    this.state = t;
    this.#onChange?.();
    return true;
  }
  #edit(fn: (t: Table) => void): boolean {
    const t = clone(this.state);
    fn(t);
    return this.#commit(t);
  }
  #inRange(i: number, n: number): boolean {
    return Number.isInteger(i) && i >= 0 && i < n;
  }

  load(table: Partial<Table>): boolean {
    return this.#commit(normalize(table));
  }
  setHeader(col: number, value: string): boolean {
    return (
      this.#inRange(col, this.state.headers.length) &&
      this.#edit((t) => {
        t.headers[col] = str(value);
      })
    );
  }
  setCell(row: number, col: number, value: string): boolean {
    return (
      this.#inRange(row, this.state.rows.length) &&
      this.#inRange(col, this.state.headers.length) &&
      this.#edit((t) => {
        t.rows[row]![col] = check(value);
      })
    );
  }
  addRow(): boolean {
    return (
      !!this.state.headers.length &&
      this.#edit((t) => {
        t.rows.push(Array(t.headers.length).fill(""));
      })
    );
  }
  removeRow(index = this.state.rows.length - 1): boolean {
    return (
      this.#inRange(index, this.state.rows.length) &&
      this.#edit((t) => {
        t.rows.splice(index, 1);
      })
    );
  }
  removeColumn(index = this.state.headers.length - 1): boolean {
    return (
      this.state.headers.length > 1 &&
      this.#inRange(index, this.state.headers.length) &&
      this.#edit((t) => {
        t.headers.splice(index, 1);
        t.alignments.splice(index, 1);
        t.rows.forEach((r) => r.splice(index, 1));
      })
    );
  }
  sort(): boolean {
    if (this.state.rows.length <= 1) return false;
    this.#edit((t) => {
      t.rows.sort((a, b) => {
        const x = str(a[0]).trim().toLowerCase(),
          y = str(b[0]).trim().toLowerCase();
        return x === ""
          ? y === ""
            ? 0
            : 1
          : y === ""
            ? -1
            : x.localeCompare(y, undefined, {
                numeric: true,
                sensitivity: "base",
              });
      });
    });
    return true;
  }
  move(kind: "row" | "column", from: number, to: number): boolean {
    const n =
      kind === "row" ? this.state.rows.length : this.state.headers.length;
    if (!this.#inRange(from, n) || !this.#inRange(to, n) || from === to)
      return false;
    return this.#edit((t) => {
      const moveArr = (arr: unknown[]) => {
        const [v] = arr.splice(from, 1);
        arr.splice(to, 0, v);
      };
      if (kind === "row") moveArr(t.rows);
      else {
        moveArr(t.headers);
        moveArr(t.alignments);
        t.rows.forEach(moveArr);
      }
    });
  }
  /** Add a column. With `members`, mark matching first-column rows; optionally create missing rows. */
  addColumn(
    header = "New Column",
    opts: {
      members?: string;
      marked?: string;
      unmarked?: string;
      createRows?: boolean;
    } = {},
  ): CheckColumnResult | null {
    if (this.isEmpty) return null;
    const members = splitNames(opts.members ?? "");
    const wanted = new Set(members.map(matchKey));
    const marked = opts.marked ?? "✅",
      unmarked = opts.unmarked ?? "❌";
    const created: string[] = [],
      unmatched: string[] = [];
    const rows = this.state.rows.map((r) => [...r]);
    for (const m of members) {
      const k = matchKey(m);
      if (
        !k ||
        rows.some((r) => matchKey(r[0]) === k) ||
        unmatched.some((u) => matchKey(u) === k)
      )
        continue;
      unmatched.push(m);
      if (opts.createRows) {
        created.push(m);
        rows.push([
          m,
          ...Array(Math.max(0, this.state.headers.length - 1)).fill(unmarked),
        ]);
      }
    }
    const next: Table = {
      headers: [...this.state.headers, str(header)],
      alignments: [...this.state.alignments, "left"],
      rows: rows.map((r) => [
        ...r,
        members.length === 0
          ? ""
          : check(wanted.has(matchKey(r[0])) ? marked : unmarked),
      ]),
    };
    return this.#commit(next) ? { created, unmatched } : null;
  }
  undo(): boolean {
    if (!this.canUndo) return false;
    this.state = clone(this.#history[--this.#index]!);
    return true;
  }
  redo(): boolean {
    if (!this.canRedo) return false;
    this.state = clone(this.#history[++this.#index]!);
    return true;
  }
  clear(): boolean {
    const changed = !this.isEmpty || this.state.alignments.length > 0;
    this.state = normalize();
    this.#history = [clone(this.state)];
    this.#index = 0;
    this.reorder = false;
    return changed;
  }
}
