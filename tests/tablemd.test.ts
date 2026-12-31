import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import {
  Editor,
  analyze,
  check,
  escapeHtml,
  format,
  isChecked,
  normalize,
  parse,
  type Table,
} from "../src/table.js";

const window = new Window();
(globalThis as { DOMParser: unknown }).DOMParser = window.DOMParser;
const tableOf = (headers: string[], rows: string[][]): Table =>
  normalize({ headers, alignments: headers.map(() => "left"), rows });

describe("parse", () => {
  test("Markdown: headers, alignments, padded rows, and check normalization", () => {
    const table = parse(
      "| Left | Done |\n| :--- | :---: |\n| Ada | yes |\n| Lin |",
    );
    expect(table.headers).toEqual(["Left", "Done"]);
    expect(table.alignments).toEqual(["left", "center"]);
    expect(table.rows).toEqual([
      ["Ada", "✅"],
      ["Lin", ""],
    ]);
    expect(isChecked("yes")).toBe(true);
    expect(check("no")).toBe("❌");
  });

  test("HTML: preserves alignment, expands colspan, normalizes values", () => {
    const table = parse(
      '<table><thead><tr><th colspan="2" style="text-align:center">People</th><th class="text-right">Score</th></tr></thead><tbody><tr><td colspan="2">x</td><td>9</td></tr></tbody></table>',
    );
    expect(table).toEqual({
      headers: ["People", "", "Score"],
      alignments: ["center", "center", "right"],
      rows: [["x", "", "9"]],
    });
  });

  test("JSON: nested record, row array, flat object, and legacy values", () => {
    expect(parse('{"A":{"Done":"✅"}}').headers).toEqual([
      "Service Name",
      "Done",
    ]);
    const arr = parse(
      '[{"name":"Ada","done":true},{"name":"Lin","notes":"later"}]',
    );
    expect(arr.headers).toEqual(["name", "done", "notes"]);
    expect(arr.rows).toEqual([
      ["Ada", "✅", ""],
      ["Lin", "", "later"],
    ]);
    const flat = parse('{"Ada":"yes","Max":null}');
    expect(flat).toEqual({
      headers: ["Key", "Value"],
      alignments: ["left", "left"],
      rows: [
        ["Ada", "✅"],
        ["Max", ""],
      ],
    });
  });

  test("rejects empty and malformed source with a useful message", () => {
    expect(() => parse("  ")).toThrow("Paste a Markdown, HTML, or JSON table");
    expect(() => parse("| A | B |\n| --- |")).toThrow("same number of columns");
    expect(() => parse('{"Ada": }')).toThrow("Invalid JSON");
  });
});

describe("check columns", () => {
  const table = tableOf(
    ["Service Name", "Provider"],
    [
      ["Real-Debrid", "✅"],
      ["AllDebrid", "✅"],
      ["**TorBox**", "❌"],
    ],
  );

  test("marks listed rows, crosses the rest, and reports unmatched names", () => {
    const editor = new Editor(table);
    const result = editor.addColumn("Premiumize", {
      members: "real-debrid, torbox",
    });
    expect(editor.state.headers).toEqual([
      "Service Name",
      "Provider",
      "Premiumize",
    ]);
    expect(editor.state.rows).toEqual([
      ["Real-Debrid", "✅", "✅"],
      ["AllDebrid", "✅", "❌"],
      ["**TorBox**", "❌", "✅"],
    ]);
    expect(result).toEqual({ created: [], unmatched: [] });
  });

  test("only creates missing rows when requested, as one undo step", () => {
    const editor = new Editor(table);
    const opts = { members: "Real-Debrid, Newcomer" };
    expect(editor.addColumn("Premiumize", opts)?.unmatched).toEqual([
      "Newcomer",
    ]);
    editor.undo();
    const added = editor.addColumn("Premiumize", { ...opts, createRows: true });
    expect(added?.created).toEqual(["Newcomer"]);
    expect(editor.undo()).toBe(true);
    expect(editor.state.headers).toEqual(["Service Name", "Provider"]);
  });
});

describe("format and analyze", () => {
  const table = {
    headers: ["Name", "Done", "Notes"],
    alignments: ["left", "center", "right"],
    rows: [
      ["Ada", "yes", "ready"],
      ["Lin", "no", "later"],
    ],
  } satisfies Table;

  test("Markdown, JSON, and HTML exports", () => {
    expect(format(table, "markdown")).toBe(
      "| Name | Done | Notes |\n| :--- | :---: | ---: |\n| Ada | ✅ | ready |\n| Lin | ❌ | later |",
    );
    expect(format(table, "json")).toContain('"Ada"');
    const raw: Table = {
      headers: ["<N>"],
      alignments: ["left"],
      rows: [["<i>"]],
    };
    expect(format(raw, "html")).toContain("&lt;i&gt;");
    expect(raw.rows[0]?.[0]).toBe("<i>");
  });

  test("analysis counts checked cells per column", () => {
    expect(analyze(table)).toBe("| **Total** = 2 | **1/2** | **0/2** |");
    expect(analyze(tableOf(["Name"], []))).toBe("");
  });
});

describe("editor", () => {
  test("undo/redo discards stale redo state", () => {
    const editor = new Editor(tableOf(["Name"], [["A"]]));
    editor.setCell(0, 0, "B");
    editor.undo();
    expect(editor.state.rows).toEqual([["A"]]);
    editor.setCell(0, 0, "C");
    expect(editor.canRedo).toBe(false);
  });

  test("add/remove rows and columns keeps the table rectangular", () => {
    const editor = new Editor(tableOf(["Name"], [["Ada"]]));
    editor.addRow();
    editor.addColumn("Done");
    expect(editor.state.rows).toEqual([
      ["Ada", ""],
      ["", ""],
    ]);
    editor.removeRow(1);
    editor.removeColumn(1);
    expect(editor.state).toEqual({
      headers: ["Name"],
      alignments: ["left"],
      rows: [["Ada"]],
    });
  });

  test("sorting an already-sorted table succeeds without error", () => {
    const editor = new Editor({
      headers: ["Name"],
      alignments: ["left"],
      rows: [["row 1"], ["row 2"], ["row 10"]],
    });
    expect(editor.sort()).toBe(true);
    expect(editor.sort()).toBe(true);
    expect(editor.sort()).toBe(true);
    expect(editor.state.rows.map((r) => r[0])).toEqual([
      "row 1",
      "row 2",
      "row 10",
    ]);
  });

  test("sort and move rows/columns preserve values and alignments", () => {
    const editor = new Editor({
      headers: ["Name", "Score"],
      alignments: ["left", "right"],
      rows: [
        ["row 10", "ten"],
        ["row 2", "two"],
        ["row 1", "one"],
      ],
    });
    editor.sort();
    expect(editor.state.rows.map((r) => r[0])).toEqual([
      "row 1",
      "row 2",
      "row 10",
    ]);
    editor.move("column", 1, 0);
    expect(editor.state).toEqual({
      headers: ["Score", "Name"],
      alignments: ["right", "left"],
      rows: [
        ["one", "row 1"],
        ["two", "row 2"],
        ["ten", "row 10"],
      ],
    });
  });

  test("escapeHtml escapes all special characters", () => {
    expect(escapeHtml('<a href="x">&\'')).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&#39;",
    );
  });
});
