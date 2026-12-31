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
  splitNames,
  type Table,
} from "../src/table.js";

const window = new Window();
(globalThis as { DOMParser: unknown }).DOMParser = window.DOMParser;

const tableOf = (headers: string[], rows: string[][]): Table =>
  normalize({ headers, alignments: headers.map(() => "left"), rows });

describe("parsing", () => {
  test("parses a Markdown table and pads short rows", () => {
    const table = parse(
      "| Name | Done |\n| --- | --- |\n| Ada | yes |\n| Lin |",
    );
    expect(table).toEqual({
      headers: ["Name", "Done"],
      alignments: ["left", "left"],
      rows: [
        ["Ada", "✅"],
        ["Lin", ""],
      ],
    });
  });

  test("preserves Markdown left, center, and right alignment", () => {
    const table = parse(
      "| Left | Middle | Right |\n| :--- | :---: | ---: |\n| a | b | c |",
    );
    expect(table.alignments).toEqual(["left", "center", "right"]);
  });

  test("parses HTML as text, preserves alignment, and expands colspan", () => {
    const table = parse(`
      <table>
        <thead><tr><th colspan="2" style="text-align: center">People</th><th class="text-right">Score</th></tr></thead>
        <tbody><tr><td colspan="2">&lt;value&gt;</td><td>9</td></tr></tbody>
      </table>
    `);
    expect(table).toEqual({
      headers: ["People", "", "Score"],
      alignments: ["center", "center", "right"],
      rows: [["<value>", "", "9"]],
    });
  });

  test("preserves empty HTML cells and normalizes legacy boolean values and symbols", () => {
    const table = parse(
      "<table><tr><th>A</th><th>B</th><th>C</th><th>D</th></tr><tr><td></td><td>false</td><td>✔️</td><td>✗</td></tr></table>",
    );
    expect(table.rows).toEqual([["", "❌", "✅", "❌"]]);
    for (const value of ["yes", "true", "y", "✅", "✔️", "✔", "✓"])
      expect(isChecked(value)).toBe(true);
    for (const value of ["no", "false", "n", "❌", "✖️", "✖", "✗", "×"])
      expect(check(value)).toBe("❌");
    expect(check("Y")).toBe("✅");
    expect(check("N")).toBe("❌");
    expect(check("ready")).toBe("ready");
  });

  test("rejects empty and malformed source with a useful message", () => {
    expect(() => parse("  ")).toThrow("Paste a Markdown, HTML, or JSON table");
    expect(() => parse("| A | B |\n| --- |")).toThrow("same number of columns");
  });
});

describe("JSON parsing", () => {
  test("parses the legacy nested record used by md-table-to-json", () => {
    const table = parse(
      JSON.stringify({
        "Service A": { "Provider One": "✅", "Provider Two": "❌" },
        "Service B": { "Provider One": "❌", "Provider Two": "✅" },
      }),
    );
    expect(table).toEqual({
      headers: ["Service Name", "Provider One", "Provider Two"],
      alignments: ["left", "left", "left"],
      rows: [
        ["Service A", "✅", "❌"],
        ["Service B", "❌", "✅"],
      ],
    });
  });

  test("round-trips the JSON export back into a table", () => {
    const table = tableOf(
      ["Name", "Done", "Notes"],
      [
        ["Ada", "✅", "ready"],
        ["Lin", "❌", "later"],
      ],
    );
    const restored = parse(format(table, "json"));
    expect(restored.headers).toEqual(["Service Name", "Done", "Notes"]);
    expect(restored.rows).toEqual([
      ["Ada", "✅", "ready"],
      ["Lin", "❌", "later"],
    ]);
  });

  test("parses an array of row objects with a union of keys", () => {
    const table = parse(
      '[{"name":"Ada","done":true},{"name":"Lin","notes":"later"}]',
    );
    expect(table.headers).toEqual(["name", "done", "notes"]);
    expect(table.rows).toEqual([
      ["Ada", "✅", ""],
      ["Lin", "", "later"],
    ]);
  });

  test("parses flat objects as key/value rows and normalizes legacy values", () => {
    const table = parse('{"Ada": "yes", "Lin": "no", "Max": null}');
    expect(table).toEqual({
      headers: ["Key", "Value"],
      alignments: ["left", "left"],
      rows: [
        ["Ada", "✅"],
        ["Lin", "❌"],
        ["Max", ""],
      ],
    });
  });

  test("keeps nested row-object values addressable instead of dropping them", () => {
    const table = parse('[{"name":"Ada","meta":{"tags":["a","b"]}}]');
    expect(table.headers).toEqual(["name", "meta"]);
    expect(table.rows).toEqual([["Ada", '{"tags":["a","b"]}']]);
    expect(parse('{"Ada": {"tags": ["a","b"]}}').rows).toEqual([
      ["Ada", '["a","b"]'],
    ]);
  });

  test("detects JSON inside parse and reports malformed JSON", () => {
    expect(parse('{"Ada": {"Done": "✅"}}').headers).toEqual([
      "Service Name",
      "Done",
    ]);
    expect(() => parse('{"Ada": }')).toThrow("Invalid JSON");
    expect(() => parse("{}")).toThrow("at least one entry");
    expect(() => parse("[]")).toThrow("at least one row object");
    expect(() => parse("[{}]")).toThrow("no keys for headers");
    expect(() => parse("[1, 2]")).toThrow("must be an object");
    expect(() => parse('"Ada"')).toThrow(
      "Not a valid HTML, JSON, or Markdown table",
    );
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

  test("splits member lists on commas, semicolons, and new lines", () => {
    expect(splitNames("a, b\nc;d ,\n")).toEqual(["a", "b", "c", "d"]);
    expect(splitNames("")).toEqual([]);
  });

  test("marks listed rows and crosses the rest, ignoring case and emphasis", () => {
    const editor = new Editor(table);
    const result = editor.addColumn("Premiumize", {
      members: "real-debrid, torbox",
    });
    expect(editor.state.headers).toEqual([
      "Service Name",
      "Provider",
      "Premiumize",
    ]);
    expect(editor.state.alignments).toEqual(["left", "left", "left"]);
    expect(editor.state.rows).toEqual([
      ["Real-Debrid", "✅", "✅"],
      ["AllDebrid", "✅", "❌"],
      ["**TorBox**", "❌", "✅"],
    ]);
    expect(result).toEqual({ created: [], unmatched: [] });
  });

  test("reports listed names without a row and only adds them on request", () => {
    const opts = { members: "Real-Debrid, Newcomer" };
    const editor = new Editor(table);
    const reported = editor.addColumn("Premiumize", opts);
    expect(reported?.unmatched).toEqual(["Newcomer"]);
    expect(reported?.created).toEqual([]);
    expect(editor.state.rows.map((row) => row[0])).toEqual([
      "Real-Debrid",
      "AllDebrid",
      "**TorBox**",
    ]);

    editor.undo();
    const added = editor.addColumn("Premiumize", { ...opts, createRows: true });
    expect(added?.created).toEqual(["Newcomer"]);
    expect(editor.state.rows).toEqual([
      ["Real-Debrid", "✅", "✅"],
      ["AllDebrid", "✅", "❌"],
      ["**TorBox**", "❌", "❌"],
      ["Newcomer", "❌", "✅"],
    ]);
  });

  test("accepts custom marks and keeps an empty member list as a plain column", () => {
    const plain = new Editor(table);
    expect(plain.addColumn("Notes")).toEqual({ created: [], unmatched: [] });
    expect(plain.state.rows.map((row) => row[2])).toEqual(["", "", ""]);
    const mirror = new Editor(table);
    expect(mirror.addColumn("Mirror")).toEqual({ created: [], unmatched: [] });
    mirror.undo();
    mirror.addColumn("Mirror", {
      members: "AllDebrid",
      marked: "supported",
      unmarked: "unsupported",
    });
    expect(mirror.state.rows.map((row) => row[2])).toEqual([
      "unsupported",
      "supported",
      "unsupported",
    ]);
  });

  test("adds the column and any created rows as one history entry", () => {
    const editor = new Editor(table);
    editor.addColumn("Premiumize", {
      members: "Real-Debrid, Newcomer",
      createRows: true,
    });
    expect(editor.state.headers).toEqual([
      "Service Name",
      "Provider",
      "Premiumize",
    ]);
    expect(editor.state.rows).toEqual([
      ["Real-Debrid", "✅", "✅"],
      ["AllDebrid", "✅", "❌"],
      ["**TorBox**", "❌", "❌"],
      ["Newcomer", "❌", "✅"],
    ]);
    expect(editor.undo()).toBe(true);
    expect(editor.state.headers).toEqual(["Service Name", "Provider"]);
    expect(editor.state.rows.map((row) => row[0])).toEqual([
      "Real-Debrid",
      "AllDebrid",
      "**TorBox**",
    ]);
  });
});

describe("formatting and analysis", () => {
  const table = {
    headers: ["Name", "Done", "Notes"],
    alignments: ["left", "center", "right"],
    rows: [
      ["Ada", "yes", "ready"],
      ["Lin", "no", "later"],
    ],
  } satisfies Table;

  test("formats Markdown headers, rows, and alignments", () => {
    expect(format(table, "markdown")).toBe(
      [
        "| Name | Done | Notes |",
        "| :--- | :---: | ---: |",
        "| Ada | ✅ | ready |",
        "| Lin | ❌ | later |",
      ].join("\n"),
    );
  });

  test("retains the legacy key/value JSON export", () => {
    expect(format(table, "json")).toBe(
      JSON.stringify(
        {
          Ada: { Done: "✅", Notes: "ready" },
          Lin: { Done: "❌", Notes: "later" },
        },
        null,
        2,
      ),
    );
  });

  test("escapes HTML content only at serialization time", () => {
    const raw: Table = {
      headers: ["<Name>", "Status"],
      alignments: ["left", "right"],
      rows: [['<img src=x onerror="x"> &', "yes"]],
    };
    const html = format(raw, "html");
    expect(html).toContain("&lt;Name&gt;");
    expect(html).toContain("&lt;img src=x onerror=&quot;x&quot;&gt; &amp;");
    expect(html).toContain('<td class="text-right">✅</td>');
    expect(raw.headers[0]).toBe("<Name>");
    expect(raw.rows[0]?.[0]).toBe('<img src=x onerror="x"> &');
  });

  test("analysis remains derived from the current state", () => {
    expect(analyze(table)).toBe("| **Total** = 2 | **1/2** | **0/2** |");
  });

  test("analysis counts only columns after the row label column", () => {
    const single = tableOf(["Name"], [["Ada"]]);
    expect(analyze(single)).toBe("| **Total** = 1 |");
    expect(analyze(tableOf(["Name"], []))).toBe("");
  });
});

describe("editor operations", () => {
  test("undoes, redoes, and discards redo states after a new edit", () => {
    const editor = new Editor(tableOf(["Name"], [["A"]]));
    expect(editor.setCell(0, 0, "B")).toBe(true);
    expect(editor.setHeader(0, "Person")).toBe(true);
    expect(editor.undo()).toBe(true);
    expect(editor.state.headers).toEqual(["Name"]);
    expect(editor.state.rows).toEqual([["B"]]);
    expect(editor.setCell(0, 0, "C")).toBe(true);
    expect(editor.canRedo).toBe(false);
    expect(editor.redo()).toBe(false);
  });

  test("records multiple consecutive mutations once each", () => {
    const editor = new Editor(tableOf(["A"], []));
    expect(editor.load(tableOf(["A"], [["1"]]))).toBe(true);
    expect(editor.load(tableOf(["A"], [["1"]]))).toBe(false);
    expect(editor.load(tableOf(["A"], [["2"]]))).toBe(true);
    expect(editor.undo()).toBe(true);
    expect(editor.state.rows).toEqual([["1"]]);
    expect(editor.undo()).toBe(true);
    expect(editor.state.rows).toEqual([]);
    expect(editor.redo()).toBe(true);
    expect(editor.state.rows).toEqual([["1"]]);
  });

  test("adds and removes rows and columns while keeping the table rectangular", () => {
    const editor = new Editor(tableOf(["Name"], [["Ada"]]));
    expect(editor.addRow()).toBe(true);
    expect(editor.state.rows[1]).toEqual([""]);
    expect(editor.addColumn("Done")).toBeTruthy();
    expect(editor.state.rows).toEqual([
      ["Ada", ""],
      ["", ""],
    ]);
    expect(editor.removeRow(1)).toBe(true);
    expect(editor.removeColumn(1)).toBe(true);
    expect(editor.state).toEqual({
      headers: ["Name"],
      alignments: ["left"],
      rows: [["Ada"]],
    });
  });

  test("sorts rows and moves rows and columns without losing cell values or alignments", () => {
    const editor = new Editor({
      headers: ["Name", "Score"],
      alignments: ["left", "right"],
      rows: [
        ["row 10", "ten"],
        ["row 2", "two"],
        ["row 1", "one"],
      ],
    });
    expect(editor.sort()).toBe(true);
    expect(editor.state.rows.map((row) => row[0])).toEqual([
      "row 1",
      "row 2",
      "row 10",
    ]);
    expect(editor.move("row", 0, 2)).toBe(true);
    expect(editor.state.rows.map((row) => row[0])).toEqual([
      "row 2",
      "row 10",
      "row 1",
    ]);
    expect(editor.move("column", 1, 0)).toBe(true);
    expect(editor.state).toEqual({
      headers: ["Score", "Name"],
      alignments: ["right", "left"],
      rows: [
        ["two", "row 2"],
        ["ten", "row 10"],
        ["one", "row 1"],
      ],
    });
    expect(editor.undo()).toBe(true);
    expect(editor.state.headers).toEqual(["Name", "Score"]);
  });

  test("uses the same history for edits and structural operations", () => {
    const editor = new Editor(tableOf(["A"], [["one"]]));
    editor.setCell(0, 0, "two");
    editor.addRow();
    editor.removeRow();
    expect(editor.undo()).toBe(true);
    expect(editor.state.rows).toEqual([["two"], [""]]);
    expect(editor.undo()).toBe(true);
    expect(editor.state.rows).toEqual([["two"]]);
  });

  test("escapeHtml escapes text", () => {
    expect(escapeHtml('<a href="x">&\'')).toBe(
      "&lt;a href=&quot;x&quot;&gt;&amp;&#39;",
    );
  });
});
