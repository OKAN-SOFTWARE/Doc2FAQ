const {readFileSync} = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const test = require("node:test");
const assert = require("node:assert/strict");
const tools = require("../../main/resources/static/project.js");
const script = readFileSync(path.resolve(__dirname, "../../main/resources/static/app.js"), "utf8");

function harness(saved = new Map(), blocked = false, fetcher = null, confirmer = () => true) {
  const elements = new Map();
  const revoked = [];
  function node(tag = "") {
    return {tag, value: "", checked: false, disabled: false, children: [], handlers: {}, textContent: "",
      addEventListener(name, fn) { this.handlers[name] = fn; },
      append(...values) { this.children.push(...values); }, replaceChildren(...values) { this.children = values; },
      focus() {}, querySelector() { return null; }, showModal() {}, click() {}, remove() {}};
  }
  function element(id) {
    if (!elements.has(id)) elements.set(id, node(id));
    return elements.get(id);
  }
  element("draft-mode").value = "extract";
  element("export-format").value = "markdown";
  element("export-scope").value = "all";
  const storage = {
    getItem(key) { if (blocked) throw new Error("Storage blocked"); return saved.get(key) ?? null; },
    setItem(key, value) { if (blocked) throw new Error("Storage blocked"); saved.set(key, value); },
    removeItem(key) { if (blocked) throw new Error("Storage blocked"); saved.delete(key); }
  };
  const context = {Doc2FaqProject: tools, document: {getElementById: element, createElement: node, body: node("body")},
    URL: {createObjectURL: () => "blob:doc2faq-test", revokeObjectURL: (url) => revoked.push(url)},
    FormData: class { append() {} }, localStorage: storage, setTimeout(fn) { fn(); return 1; }, clearTimeout() {}, confirm: confirmer,
    fetch: fetcher || (async () => ({ok: true, json: async () => ({items: [{question: "Where is support?", answer: "Ask the team.",
      source: {section: "Support", startLine: 1, endLine: 2, excerpt: "Q: Where is support?\nA: Ask the team."}}]})}))};
  vm.runInNewContext(script, context);
  return {element, saved, revoked};
}

async function makeDraft(app) {
  app.element("source-text").value = "Q: Where is support?\nA: Ask the team.";
  app.element("source-text").handlers.input();
  await app.element("generate-btn").handlers.click();
}

function descendants(node) { return [node, ...node.children.flatMap(descendants)]; }

test("autosave is off by default and never writes document text until enabled", async () => {
  const app = harness(); await makeDraft(app);
  assert.equal(app.saved.size, 0);
  app.element("autosave-toggle").checked = true;
  app.element("autosave-toggle").handlers.change();
  const data = JSON.parse(app.saved.get("doc2faq.project.v1"));
  assert.equal(data.source.text, "Q: Where is support?\nA: Ask the team.");
  assert.equal(data.items[0].answer, "Ask the team.");
  assert.equal(app.saved.get("doc2faq.autosave"), "true");
});

test("saved edits restore on reload and clearing storage leaves the open workspace intact", async () => {
  const app = harness(); await makeDraft(app);
  app.element("autosave-toggle").checked = true; app.element("autosave-toggle").handlers.change();
  const answer = descendants(app.element("results")).find((node) => node.tag === "textarea");
  answer.value = "Updated support instructions."; answer.handlers.input();
  const restored = harness(app.saved);
  assert.equal(restored.element("faq-count").textContent, "1 ITEM");
  assert.equal(restored.element("source-text").value, app.element("source-text").value);
  assert.ok(descendants(restored.element("results")).some((node) => node.textContent === "Edited — recheck against the source"));
  restored.element("clear-saved-btn").handlers.click();
  assert.equal(restored.saved.size, 0);
  assert.equal(restored.element("faq-count").textContent, "1 ITEM");
  assert.equal(harness(restored.saved).element("faq-count").textContent, "0 ITEMS");
});

test("disabling autosave removes stored text and the preference", async () => {
  const app = harness(); await makeDraft(app);
  app.element("autosave-toggle").checked = true; app.element("autosave-toggle").handlers.change();
  app.element("autosave-toggle").checked = false; app.element("autosave-toggle").handlers.change();
  assert.equal(app.saved.size, 0);
  assert.equal(app.element("faq-count").textContent, "1 ITEM");
});

test("canceling Clear saved data preserves the browser copy and current work", async () => {
  const app = harness(new Map(), false, null, () => false);
  await makeDraft(app);
  app.element("autosave-toggle").checked = true;
  app.element("autosave-toggle").handlers.change();
  assert.equal(app.saved.has("doc2faq.project.v1"), true);
  app.element("clear-saved-btn").handlers.click();
  assert.equal(app.saved.has("doc2faq.project.v1"), true);
  assert.equal(app.saved.get("doc2faq.autosave"), "true");
  assert.equal(app.element("faq-count").textContent, "1 ITEM");
});

test("blocked storage and an invalid saved project leave the app usable", async () => {
  const app = harness(new Map(), true); await makeDraft(app);
  app.element("autosave-toggle").checked = true; app.element("autosave-toggle").handlers.change();
  assert.equal(app.element("faq-count").textContent, "1 ITEM");
  assert.match(app.element("save-status").textContent, /unavailable/);
  const invalid = harness(new Map([["doc2faq.autosave", "true"], ["doc2faq.project.v1", "bad JSON"]]));
  assert.equal(invalid.element("source-text").value, "");
  assert.match(invalid.element("save-status").textContent, /could not be restored/);
});

test("removing and undoing restores the answer and exact source excerpt", async () => {
  const app = harness(); await makeDraft(app);
  const remove = descendants(app.element("results")).find((node) => node.textContent === "Remove");
  remove.handlers.click();
  assert.equal(app.element("faq-count").textContent, "0 ITEMS");
  app.element("undo-btn").handlers.click();
  assert.equal(app.element("faq-count").textContent, "1 ITEM");
  assert.ok(descendants(app.element("results")).some((node) => node.tag === "pre" && node.textContent.includes("A: Ask the team.")));
});

test("a later FAQ edit clears snapshot undo so newer edits cannot be overwritten", async () => {
  const app = harness(); await makeDraft(app);
  app.element("add-item-btn").handlers.click();
  descendants(app.element("results")).find((node) => node.textContent === "Remove").handlers.click();
  assert.equal(app.element("undo-btn").disabled, false);
  const answer = descendants(app.element("results")).find((node) => node.tag === "textarea");
  answer.value = "Keep this newer edit."; answer.handlers.input();
  assert.equal(app.element("undo-btn").disabled, true);
  app.element("undo-btn").handlers.click();
  assert.equal(answer.value, "Keep this newer edit.");
  assert.equal(app.element("faq-count").textContent, "1 ITEM");
});

test("editing questions updates both similarity flags without closing the source excerpt", async () => {
  const app = harness(); await makeDraft(app);
  app.element("add-item-btn").handlers.click();
  const source = descendants(app.element("results")).find((node) => node.className === "source-details");
  source.open = true;
  const questions = descendants(app.element("results")).filter((node) => node.className === "faq-edit-question");
  questions[1].value = questions[0].value; questions[1].handlers.input();
  assert.equal(descendants(app.element("results")).filter((node) => node.className === "similar-review").length, 2);
  questions[0].value = "When does the agreement end?"; questions[0].handlers.input();
  assert.equal(descendants(app.element("results")).filter((node) => node.className === "similar-review").length, 0);
  assert.ok(descendants(app.element("results")).includes(source));
  assert.equal(source.open, true);
});

test("a delayed file read cannot replace text typed after the import began", async () => {
  const app = harness();
  let finish;
  const pending = new Promise((resolve) => { finish = resolve; });
  const input = app.element("file-input");
  input.files = [{name: "old.txt", size: 10, text: () => pending}];
  const importing = input.handlers.change({target: input});
  app.element("source-text").value = "Newer text.";
  app.element("source-text").handlers.input();
  finish("Older imported text."); await importing;
  assert.equal(app.element("source-text").value, "Newer text.");
});

test("invalid project files leave the current source and FAQs untouched", async () => {
  const app = harness(); await makeDraft(app);
  const input = app.element("project-input");
  input.files = [{size: 12, text: async () => "{broken"}];
  await input.handlers.change({target: input});
  assert.equal(app.element("faq-count").textContent, "1 ITEM");
  assert.equal(app.element("source-text").value, "Q: Where is support?\nA: Ask the team.");
  assert.equal(app.element("status").className, "status error");
});

test("uploading a PDF fills in its document title and download name", async () => {
  const app = harness(new Map(), false, async () => ({ok: true, json: async () => ({text: "Q: What?\nA: Example."})}));
  const input = app.element("file-input");
  input.files = [{name: "TEst Data.pdf", size: 100}];
  await input.handlers.change({target: input});
  assert.equal(app.element("project-title").value, "TEst Data");
  assert.equal(app.element("download-name").value, "testdata-Doc2FAQ");
  assert.equal(app.element("source-filename").textContent, "TEst Data.pdf");
  app.element("source-text").value += " Updated."; app.element("source-text").handlers.input();
  assert.equal(app.element("download-name").value, "testdata-Doc2FAQ");
  assert.equal(app.element("source-filename").textContent, "TEst Data.pdf");
});

test("clear document removes source, draft, names and saved text without restoring them on reload", async () => {
  const app = harness(); await makeDraft(app);
  app.element("autosave-toggle").checked = true; app.element("autosave-toggle").handlers.change();
  app.element("clear-document-btn").handlers.click();
  assert.equal(app.element("source-text").value, "");
  assert.equal(app.element("faq-count").textContent, "0 ITEMS");
  assert.equal(app.element("project-title").value, "FAQ draft");
  assert.equal(app.element("download-name").value, "document-Doc2FAQ");
  assert.equal(app.element("source-filename").textContent, "No document loaded");
  assert.equal(app.saved.has("doc2faq.project.v1"), false);
  assert.equal(app.saved.get("doc2faq.autosave"), "true");
  assert.equal(app.element("clear-document-btn").disabled, true);
  const restored = harness(app.saved);
  assert.equal(restored.element("source-text").value, "");
  assert.equal(restored.element("faq-count").textContent, "0 ITEMS");
});

test("clearing an import discards its late result and does not enable a newer pending upload", async () => {
  const responses = [];
  const app = harness(new Map(), false, () => new Promise(resolve => responses.push(resolve)));
  const input = app.element("file-input");
  input.files = [{name: "old.pdf", size: 100}];
  const oldImport = input.handlers.change({target: input});
  assert.equal(app.element("clear-document-btn").disabled, false);
  app.element("clear-document-btn").handlers.click();
  input.files = [{name: "New Data.pdf", size: 100}];
  const newImport = input.handlers.change({target: input});
  responses[0]({ok: true, json: async () => ({text: "Old content."})});
  await oldImport;
  assert.equal(input.disabled, true);
  assert.equal(app.element("source-text").value, "");
  responses[1]({ok: true, json: async () => ({text: "New content."})});
  await newImport;
  assert.equal(app.element("source-text").value, "New content.");
  assert.equal(app.element("download-name").value, "newdata-Doc2FAQ");
  assert.equal(input.disabled, false);
});

test("clearing during generation discards the old FAQ response", async () => {
  let finish;
  const app = harness(new Map(), false, () => new Promise(resolve => {finish = resolve;}));
  app.element("source-text").value = "Q: What?\nA: Old document.";
  const request = app.element("generate-btn").handlers.click();
  app.element("clear-document-btn").handlers.click();
  finish({ok: true, json: async () => ({items: [{question: "What?", answer: "Old document."}]})});
  await request;
  assert.equal(app.element("faq-count").textContent, "0 ITEMS");
  assert.equal(app.element("source-text").value, "");
  assert.match(app.element("status").textContent, /cleared/);
  assert.equal(app.element("generate-btn").disabled, false);
});

test("clearing during a PDF export prevents an old document download", async () => {
  let finishExport;
  let blobRead = false;
  const app = harness(new Map(), false, async (url) => {
    if (url.endsWith("/export/pdf")) return new Promise(resolve => { finishExport = resolve; });
    return {ok: true, json: async () => ({items: [{question: "Where is support?", answer: "Ask the team."}]})};
  });
  await makeDraft(app);
  app.element("export-format").value = "pdf";
  const request = app.element("download-btn").handlers.click();
  app.element("clear-document-btn").handlers.click();
  finishExport({ok: true, blob: async () => { blobRead = true; return {}; }});
  await request;
  assert.equal(blobRead, false);
  assert.equal(app.element("faq-count").textContent, "0 ITEMS");
  assert.match(app.element("status").textContent, /cleared/);
});


test("approvals persist through autosave and reset when an answer or question changes", async () => {
  const app = harness(); await makeDraft(app);
  app.element("autosave-toggle").checked = true; app.element("autosave-toggle").handlers.change();
  let select = descendants(app.element("results")).find(node => node.className === "review-status-select");
  select.value = "approved"; select.handlers.change();
  const restored = harness(app.saved);
  assert.match(restored.element("review-summary").textContent, /1 approved/);
  const answer = descendants(restored.element("results")).find(node => node.tag === "textarea");
  answer.value = "Updated answer."; answer.handlers.input();
  assert.match(restored.element("review-summary").textContent, /0 approved/);
  select = descendants(restored.element("results")).find(node => node.className === "review-status-select");
  select.value = "approved"; select.handlers.change();
  const question = descendants(restored.element("results")).find(node => node.className === "faq-edit-question");
  question.value = "New question?"; question.handlers.input();
  assert.equal(select.value, "needs-review");
  assert.equal(JSON.parse(restored.saved.get("doc2faq.project.v1")).items[0].reviewStatus, "needs-review");
});

test("search and review filters combine without changing exports or losing typed edits", async () => {
  const app = harness(); await makeDraft(app);
  app.element("add-item-btn").handlers.click();
  const cards = descendants(app.element("results")).filter(node => node.className === "faq-editor");
  const select = descendants(cards[0]).find(node => node.className === "review-status-select");
  select.value = "approved"; select.handlers.change();
  app.element("review-filter").value = "approved"; app.element("review-filter").handlers.change();
  assert.equal(cards[0].hidden, false); assert.equal(cards[1].hidden, true);
  app.element("search-input").value = "TEAM"; app.element("search-input").handlers.input();
  assert.match(app.element("review-summary").textContent, /1 of 2/);
  const answer = descendants(cards[0]).find(node => node.tag === "textarea");
  answer.value = "New answer without the search term."; answer.handlers.input();
  assert.equal(cards[0].hidden, true);
  app.element("clear-filters-btn").handlers.click();
  assert.equal(cards[0].hidden, false); assert.equal(cards[1].hidden, false);
  assert.equal(answer.value, "New answer without the search term.");
  // The incomplete hidden FAQ still blocks export; filters never remove it from the draft.
  assert.equal(app.element("download-btn").disabled, true);
  assert.equal(app.element("faq-count").textContent, "2 ITEMS");
});

test("blank FAQs cannot be approved and new entries remain visible after filtering", async () => {
  const app = harness(); await makeDraft(app);
  app.element("review-filter").value = "approved"; app.element("review-filter").handlers.change();
  app.element("add-item-btn").handlers.click();
  assert.equal(app.element("review-filter").value, "all");
  const selects = descendants(app.element("results")).filter(node => node.className === "review-status-select");
  selects[1].value = "approved"; selects[1].handlers.change();
  assert.equal(selects[1].value, "needs-review");
  assert.match(app.element("status").textContent, /Complete/);
});

test("source viewer highlights exact passages and closes when the selected FAQ disappears", async () => {
  const app = harness(); await makeDraft(app);
  descendants(app.element("results")).find(node => node.textContent === "View source beside answer").handlers.click();
  assert.equal(app.element("source-viewer").hidden, false);
  const highlighted = descendants(app.element("source-viewer-content")).filter(node => node.tag === "mark");
  assert.equal(highlighted.length, 2);
  assert.equal(highlighted[1].textContent, "A: Ask the team.");
  app.element("search-input").value = "No match"; app.element("search-input").handlers.input();
  assert.equal(app.element("source-viewer").hidden, true);
  app.element("clear-filters-btn").handlers.click();
  assert.equal(app.element("source-viewer").hidden, false);
  app.element("clear-document-btn").handlers.click();
  assert.equal(app.element("source-viewer").hidden, true);
  assert.equal(app.element("source-viewer-content").children.length, 0);
});

test("manual FAQs show an explicit no-reference notice in the source viewer", async () => {
  const app = harness(); app.element("add-item-btn").handlers.click();
  descendants(app.element("results")).find(node => node.textContent === "View source beside answer").handlers.click();
  assert.match(app.element("source-viewer-note").textContent, /no automatic source reference/);
  assert.equal(descendants(app.element("source-viewer-content")).filter(node => node.tag === "mark").length, 0);
});

test("editing FAQs preserves source viewer nodes and scroll; only explicit selection scrolls passages", async () => {
  const app = harness(); await makeDraft(app);
  const content = app.element("source-viewer-content");
  let passageScrolls = 0;
  content.querySelector = () => ({scrollIntoView() { passageScrolls++; }});
  const open = descendants(app.element("results")).find(node => node.textContent === "View source beside answer");
  open.handlers.click();
  assert.equal(passageScrolls, 1);
  const originalRows = [...content.children];
  content.scrollTop = 125;
  for (const className of ["faq-edit-answer", "faq-edit-question"]) {
    const field = descendants(app.element("results")).find(node => node.className === className);
    field.value = "Updated text"; field.handlers.input();
    assert.equal(content.children[0], originalRows[0]);
    assert.equal(content.scrollTop, 125);
    assert.equal(passageScrolls, 1);
  }
  const select = descendants(app.element("results")).find(node => node.className === "review-status-select");
  select.value = "approved"; select.handlers.change();
  assert.equal(content.children[0], originalRows[0]);
  assert.equal(passageScrolls, 1);
  open.handlers.click();
  assert.equal(passageScrolls, 2);
  app.element("close-source-btn").handlers.click();
  assert.equal(content.children.length, 0);
});

test("approved-only export uses the same entries for preview and both binary formats", async () => {
  const payloads = [];
  const app = harness(new Map(), false, async (url, options) => {
    if (url.includes("/export/")) {
      payloads.push(JSON.parse(options.body));
      return {ok: true, blob: async () => ({})};
    }
    return {ok: true, json: async () => ({items: [{question: "Approved question?", answer: "Complete answer."}]})};
  });
  await makeDraft(app);
  const scope = app.element("export-scope");
  scope.value = "approved"; scope.handlers.change();
  assert.equal(app.element("preview-btn").disabled, true);
  assert.match(app.element("export-count").textContent, /0 FAQs selected/);
  const review = descendants(app.element("results")).find(node => node.className === "review-status-select");
  review.value = "approved"; review.handlers.change();
  app.element("add-item-btn").handlers.click();
  app.element("review-filter").value = "needs-review"; app.element("review-filter").handlers.change();
  assert.match(app.element("export-count").textContent, /1 FAQ selected/);
  app.element("preview-btn").handlers.click();
  assert.deepEqual(app.element("preview-content").children.map(node => node.textContent),
    ["FAQ draft", "Approved question?", "Complete answer."]);
  for (const format of ["pdf", "docx"]) {
    app.element("export-format").value = format;
    await app.element("download-btn").handlers.click();
  }
  assert.deepEqual(payloads.map(({items}) => items.map(({question}) => question)), [
    ["Approved question?"], ["Approved question?"]
  ]);
  scope.value = "all"; scope.handlers.change();
  assert.equal(app.element("download-btn").disabled, true);
});

test("browser PDF page links use original page numbers and release the file when source changes", async () => {
  const pdfPages = [{page: 3, startLine: 1, endLine: 2}];
  const text = "Q: What?\nA: This.";
  const app = harness(new Map(), false, async url => ({ok: true, json: async () =>
    url.includes("/documents/") ? {text, pdfPages} : {items: [{question: "What?", answer: "This.",
      source: {section: "What?", startLine: 1, endLine: 2, excerpt: text}}]}}));
  const input = app.element("file-input");
  input.files = [{name: "guide.pdf", size: 100, slice() { return {}; }}];
  await input.handlers.change({target: input});
  await app.element("generate-btn").handlers.click();
  const view = descendants(app.element("results")).find(node => node.textContent === "View source beside answer");
  view.handlers.click();
  const [link] = app.element("source-pdf-pages").children;
  assert.equal(link.href, "blob:doc2faq-test#page=3");
  app.element("autosave-toggle").checked = true;
  app.element("autosave-toggle").handlers.change();
  const restored = harness(app.saved);
  descendants(restored.element("results")).find(node => node.textContent === "View source beside answer").handlers.click();
  assert.match(restored.element("source-viewer-note").textContent, /PDF page 3/);
  assert.equal(restored.element("source-pdf-pages").children.length, 0);
  app.element("source-text").handlers.input();
  assert.deepEqual(app.revoked, ["blob:doc2faq-test"]);
  assert.equal(app.element("source-pdf-pages").children.length, 0);
});
