const {readFileSync} = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");

const scriptPath = path.resolve(__dirname, "../../main/resources/static/app.js");
const source = readFileSync(scriptPath, "utf8");

test("PDF and Word are the first two export choices, with PDF selected by default", () => {
  const html = readFileSync(path.resolve(__dirname, "../../main/resources/static/index.html"), "utf8");
  const menu = html.match(/<select id="export-format"[^>]*>([\s\S]*?)<\/select>/)?.[1];
  assert.ok(menu, "Export format selector is present");
  const options = [...menu.matchAll(/<option value="([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(options, ["pdf", "docx", "markdown", "json", "html"]);
  assert.match(menu, /<option value="pdf" selected>PDF<\/option>/);
  assert.match(html, /id="download-extension"[^>]*>\.pdf<\/span>/);
  assert.match(html, /id="download-btn"[^>]*>Download \.pdf<\/button>/);
});

// This app has no frontend dependencies. Test the actual export functions with tiny DOM stubs.
const scope = {value: "all", addEventListener() {}};
const stub = (id) => id === "export-scope" ? scope : {value: "extract", addEventListener() {}};
const context = {Doc2FaqProject: require("../../main/resources/static/project.js"), document: {getElementById: stub}};
const withoutBoot = source.replace(/updateModeText\(\);\s*updateCount\(\);\s*render\(\);\s*$/, "");
vm.runInNewContext(withoutBoot +
  "\nglobalThis.exportsUnderTest = {" +
  "setItems: (next) => { items = next; }, " +
  "markdown, json, html, escapeHtml, validDraft, exportData};\n", context);
const app = context.exportsUnderTest;

test("Markdown and JSON exports include user-edited FAQ values", () => {
  app.setItems([{question: "How much?", answer: "USD 50 < monthly"}]);
  assert.match(app.markdown(), /## How much\?/);
  const data = JSON.parse(app.json());
  assert.equal(data.items[0].answer, "USD 50 < monthly");
  assert.equal(app.validDraft(), true);
});

test("HTML export escapes untrusted document text", () => {
  app.setItems([{
    question: '<img src=x onerror=alert("x")>',
    answer: '<script>alert("x")</script> & clear'
  }]);
  const output = app.html();
  assert.match(output, /&lt;img src=x/);
  assert.match(output, /&lt;script&gt;/);
  assert.match(output, /&amp; clear/);
  assert.doesNotMatch(output, /<script>/);
  assert.doesNotMatch(output, /<img src=x/);
});

test("Blank FAQ entries cannot be exported", () => {
  app.setItems([{question: "What?", answer: "  "}]);
  assert.equal(app.validDraft(), false);
});

test("Selected export format controls output and extension", () => {
  app.setItems([{question: "What?", answer: "Yes."}]);
  const item = app.exportData();
  assert.equal(item.ext, "md");
  assert.match(item.text, /## What\?/);
});

test("all text export formats omit unapproved entries in approved-only scope", () => {
  app.setItems([
    {question: "Ready?", answer: "Yes.", reviewStatus: "approved"},
    {question: "Should this stay private?", answer: "", reviewStatus: "needs-review"}
  ]);
  scope.value = "approved";
  try {
    assert.equal(app.validDraft(), true);
    for (const exportText of [app.markdown(), app.html(), app.json()]) {
      assert.match(exportText, /Ready\?/);
      assert.doesNotMatch(exportText, /stay private/);
    }
  } finally {
    scope.value = "all";
  }
  assert.equal(app.validDraft(), false);
});
