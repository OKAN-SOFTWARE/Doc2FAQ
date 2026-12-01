"use strict";

const MAX_CHARS = 50_000;
const MAX_TEXT_FILE_BYTES = 256_000;
const MAX_UPLOAD_FILE_BYTES = 5 * 1024 * 1024;
const MAX_ITEMS = 30;
const projectTools = globalThis.Doc2FaqProject;
const SAVE_KEY = "doc2faq.project.v1";
const AUTOSAVE_KEY = "doc2faq.autosave";

const extractExample = [
  "## What is Doc2FAQ?",
  "Doc2FAQ creates reviewable FAQ drafts from documents.",
  "",
  "## Which files are supported?",
  "TXT, Markdown, PDF, and DOCX files are supported.",
  "",
  "Q: Does it call an AI provider?",
  "A: No. Both modes use local, deterministic processing."
].join("\n");
const generateExample = [
  "# Team Knowledge Guide",
  "",
  "## Services",
  "The team provides onboarding guides, project templates, and a shared knowledge base.",
  "",
  "## Team Responsibilities",
  "Team members keep project notes current and review shared documents for clarity.",
  "",
  "## Knowledge Sharing",
  "Useful examples and project decisions are collected in the shared notes.",
  "",
  "## Support",
  "Ask questions in the team channel and include the steps needed to reproduce a problem."
].join("\n");

const $ = (id) => document.getElementById(id);
const source = $("source-text");
const status = $("status");
const search = $("search-input");
const results = $("results");
const count = $("faq-count");
const draftButton = $("generate-btn");
const copyButton = $("copy-btn");
const downloadButton = $("download-btn");
const formatSelect = $("export-format");
const exportScope = $("export-scope");
const addButton = $("add-item-btn");
const modeSelect = $("draft-mode");
let items = [];
let draftRevision = 0;
let sourceName = "Pasted text";
let pdfPages = [];
let originalPdfUrl = null;
let undoHistory = [];
let saveTimer;
let importRevision = 0;
let reviewUpdaters = [];
let filterUpdaters = [];
let activeSourceId = null;
let sourceViewKey = null;
let activeDraftRequest = 0;
let activeExportRequest = 0;
let exporting = false;

function projectTitle() { return $("project-title").value.trim() || "FAQ draft"; }

function currentProject() {
  return {type: "doc2faq-project", schemaVersion: 2, title: projectTitle(), mode: selectedMode(),
    downloadName: $("download-name").value, source: {text: source.value, name: sourceName, pdfPages}, items};
}

function autosave() {
  if (!$("autosave-toggle").checked) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(SAVE_KEY, projectTools.serialize(currentProject()));
      $("save-status").textContent = "Saved in this browser";
    } catch {
      $("save-status").textContent = "Browser save unavailable. Download a project to keep your work.";
    }
  }, 250);
}

function remember() {
  draftRevision++;
  undoHistory.push(JSON.stringify(items));
  if (undoHistory.length > 20) undoHistory.shift();
}

function applyProject(project) {
  draftRevision++;
  importRevision++;
  activeDraftRequest++;
  activeExportRequest++;
  exporting = false;
  draftButton.disabled = false;
  $("file-input").disabled = false;
  source.value = project.source.text;
  sourceName = project.source.name;
  setOriginalPdf(project.source.pdfPages || []);
  exportScope.value = "all";
  $("project-title").value = project.title;
  $("download-name").value = projectTools.downloadFilename(project.downloadName, "pdf").replace(/\.pdf$/, "");
  modeSelect.value = project.mode;
  items = project.items;
  undoHistory = [];
  resetReviewView();
  updateModeText(); updateCount(); render(); autosave();
}

function restoreSavedProject() {
  try {
    if (localStorage.getItem(AUTOSAVE_KEY) !== "true") return;
    $("autosave-toggle").checked = true;
    const saved = localStorage.getItem(SAVE_KEY);
    if (saved) {
      applyProject(projectTools.parse(saved));
      setStatus("Restored your saved project from this browser.", "success");
    }
  } catch {
    $("save-status").textContent = "Saved project could not be restored. Clear saved data or open a project file.";
  }
}

function setStatus(message, kind = "") {
  status.textContent = message;
  status.className = "status" + (kind ? " " + kind : "");
}

function selectedMode() {
  return modeSelect.value === "generate" ? "generate" : "extract";
}

function updateCount() {
  $("char-count").textContent = source.value.length.toLocaleString() + " / 50,000 characters";
}

function updateModeText() {
  const generating = selectedMode() === "generate";
  $("mode-description").textContent = generating
    ? "Generate source-grounded questions from headings and document passages. Local rules only; review each answer."
    : "Extract questions already written in the document, such as Markdown question headings or Q:/A: pairs.";
  $("results-intro").textContent = generating
    ? "Questions are suggested from the source text without an AI service. Edit and verify before sharing."
    : "Explicit questions and their written answers are extracted. Edit and verify before sharing.";
  draftButton.textContent = generating ? "Generate FAQ draft ↗" : "Extract FAQ draft ↗";
}

function exportItems() {
  return exportScope.value === "approved" ? items.filter((item) => item.reviewStatus === "approved") : items;
}

function validDraft(entries = exportItems()) {
  return entries.length > 0 && entries.every((item) =>
    typeof item.question === "string" && item.question.trim() &&
    typeof item.answer === "string" && item.answer.trim());
}

function updateControls() {
  const hasItems = items.length > 0;
  const entries = exportItems();
  const ready = validDraft(entries);
  exportScope.disabled = !hasItems;
  $("export-count").textContent = entries.length + (entries.length === 1 ? " FAQ selected" : " FAQs selected") +
    (hasItems && !entries.length ? " · Approve a FAQ to export it." :
      entries.length && !ready ? " · Complete the selected questions and answers." : "");
  search.disabled = !hasItems;
  $("review-filter").disabled = !hasItems;
  $("clear-filters-btn").disabled = !search.value && !["needs-review", "approved"].includes($("review-filter").value);
  copyButton.disabled = !ready || ["pdf", "docx"].includes(formatSelect.value);
  downloadButton.disabled = !ready || exporting;
  formatSelect.disabled = !hasItems;
  addButton.disabled = items.length >= MAX_ITEMS;
  $("preview-btn").disabled = !ready;
  $("undo-btn").disabled = !undoHistory.length;
  const ext = {markdown: "md", json: "json", html: "html", pdf: "pdf", docx: "docx"}[formatSelect.value] || "md";
  downloadButton.textContent = "Download ." + ext;
  $("download-extension").textContent = "." + ext;
  $("source-filename").textContent = source.value ? sourceName : "No document loaded";
  $("clear-document-btn").disabled = !source.value && !hasItems && !$("file-input").disabled;
  count.textContent = items.length + (items.length === 1 ? " ITEM" : " ITEMS");
}

function makeButton(label, className, handler, disabled = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = label;
  button.disabled = disabled;
  button.addEventListener("click", handler);
  return button;
}

function move(item, offset) {
  const from = items.indexOf(item);
  const to = from + offset;
  if (from < 0 || to < 0 || to >= items.length) return;
  draftRevision++;
  undoHistory = [];
  [items[from], items[to]] = [items[to], items[from]];
  render(); autosave();
}

function resetReviewView() {
  search.value = "";
  $("review-filter").value = "all";
  activeSourceId = null;
}

function matchesReview(item) {
  const term = search.value.trim().toLocaleLowerCase();
  const filter = $("review-filter").value;
  return (item.question + " " + item.answer).toLocaleLowerCase().includes(term) &&
    (!["approved", "needs-review"].includes(filter) || item.reviewStatus === filter);
}

function updateReviewSummary() {
  const approved = items.filter((item) => item.reviewStatus === "approved").length;
  const shown = items.filter(matchesReview).length;
  $("review-summary").textContent = shown + " of " + items.length + " FAQs shown · " +
    approved + " approved · " + (items.length - approved) + " need review";
  $("no-matches").hidden = shown > 0;
  for (const update of filterUpdaters) update();
  updateControls();
  renderSourceViewer();
}

function setOriginalPdf(pages = [], file) {
  if (originalPdfUrl) URL.revokeObjectURL(originalPdfUrl);
  originalPdfUrl = file && pages.length ? URL.createObjectURL(file.slice(0, file.size, "application/pdf")) : null;
  pdfPages = pages;
}

function pagesForReference(reference) {
  return pdfPages.filter(({startLine, endLine}) => startLine <= reference.endLine && endLine >= reference.startLine);
}

function pdfPageLabel(pages) {
  return pages.length === 1 ? "PDF page " + pages[0].page : "PDF pages " + pages.map(({page}) => page).join(", ");
}

function renderSourceViewer(revealSelection = false) {
  const item = items.find((entry) => entry.id === activeSourceId && matchesReview(entry));
  const viewer = $("source-viewer");
  const pageLinks = $("source-pdf-pages");
  const content = $("source-viewer-content");
  viewer.hidden = !item;
  if (!item) {
    content.replaceChildren();
    pageLinks.replaceChildren();
    sourceViewKey = null;
    return;
  }
  $("source-viewer-title").textContent = "Source for FAQ " + (items.indexOf(item) + 1);
  const key = JSON.stringify([item.id, source.value, item.sources, pdfPages, originalPdfUrl]);
  if (key === sourceViewKey) {
    if (revealSelection) content.querySelector(".source-line-selected")?.scrollIntoView?.({block: "nearest"});
    return;
  }
  sourceViewKey = key;
  content.replaceChildren();
  pageLinks.replaceChildren();
  $("source-viewer-note").textContent = item.sources.length
    ? "Compare the highlighted passages with your edited answer."
    : "This FAQ was added manually and has no automatic source reference.";
  const sourceLines = source.value.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);
  const selected = new Set();
  const referencedPages = new Set();
  for (const ref of item.sources) {
    if (Number.isInteger(ref.startLine) && Number.isInteger(ref.endLine) && ref.startLine >= 1 &&
        ref.endLine >= ref.startLine && ref.endLine <= sourceLines.length &&
        sourceLines.slice(ref.startLine - 1, ref.endLine).join("\n") === ref.excerpt) {
      for (const page of pagesForReference(ref)) referencedPages.add(page);
      for (let line = ref.startLine; line <= ref.endLine; line++) selected.add(line);
    }
  }
  if (item.sources.length && !selected.size) {
    $("source-viewer-note").textContent = "The saved references do not match this document. Check the source manually.";
  }
  const pages = pdfPages.filter((page) => referencedPages.has(page));
  if (pages.length) {
    if (!originalPdfUrl) {
      $("source-viewer-note").textContent += " " + pdfPageLabel(pages) + " in the original file.";
    } else {
      for (const {page} of pages) {
        const link = document.createElement("a");
        link.className = "button button-quiet";
        link.textContent = "Open PDF page " + page + " ↗";
        link.href = originalPdfUrl + "#page=" + page;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        pageLinks.append(link);
      }
    }
  }
  for (const [index, text] of sourceLines.entries()) {
    const row = document.createElement("div");
    row.className = selected.has(index + 1) ? "source-line source-line-selected" : "source-line";
    const label = document.createElement("span");
    label.className = "source-line-number";
    label.textContent = String(index + 1);
    const passage = document.createElement(selected.has(index + 1) ? "mark" : "span");
    passage.textContent = text || " ";
    row.append(label, passage); content.append(row);
  }
  if (revealSelection) content.querySelector(".source-line-selected")?.scrollIntoView?.({block: "nearest"});
}

function render() {
  reviewUpdaters = [];
  filterUpdaters = [];
  results.replaceChildren();
  const empty = document.createElement("div");
  empty.id = "no-matches";
  empty.className = "empty-state";
  const title = document.createElement("h4");
  title.textContent = items.length ? "No matching answers." : "Your answers will appear here.";
  const hint = document.createElement("p");
  hint.textContent = items.length ? "Try another search or clear the review filters." :
    "Load the example or add text on the left, then create your first draft.";
  empty.append(title, hint); results.append(empty);

  for (const item of items) {
    const index = items.indexOf(item);
    const card = document.createElement("section");
    card.className = "faq-editor";
    filterUpdaters.push(() => { card.hidden = !matchesReview(item); });

    const heading = document.createElement("div");
    heading.className = "faq-editor-heading";
    const number = document.createElement("span");
    number.className = "faq-editor-index";
    number.textContent = "FAQ " + String(index + 1).padStart(2, "0");
    const cardActions = document.createElement("div");
    cardActions.className = "faq-editor-actions";
    cardActions.append(
      makeButton("↑", "editor-action", () => move(item, -1), index === 0),
      makeButton("↓", "editor-action", () => move(item, 1), index === items.length - 1),
      makeButton("Remove", "editor-action editor-remove", () => {
        remember();
        const found = items.indexOf(item);
        if (found !== -1) items.splice(found, 1);
        render(); autosave();
        setStatus("FAQ removed. Use Undo to restore it.", "success");
      })
    );
    heading.append(number, cardActions);

    const questionLabel = document.createElement("label");
    questionLabel.className = "field-label";
    questionLabel.htmlFor = "faq-question-" + index;
    questionLabel.textContent = "QUESTION";
    const question = document.createElement("input");
    question.id = questionLabel.htmlFor;
    question.className = "faq-edit-question";
    question.type = "text";
    question.maxLength = 500;
    question.value = item.question;
    question.addEventListener("input", () => {
      draftRevision++;
      undoHistory = [];
      item.question = question.value;
      item.reviewStatus = "needs-review";
      updateReviewStatus(); updateReviewSummary();
      updateControls(); updateBadge();
      for (const update of reviewUpdaters) update();
      autosave();
    });

    const answerLabel = document.createElement("label");
    answerLabel.className = "field-label";
    answerLabel.htmlFor = "faq-answer-" + index;
    answerLabel.textContent = "ANSWER";
    const answer = document.createElement("textarea");
    answer.id = answerLabel.htmlFor;
    answer.className = "faq-edit-answer";
    answer.rows = 4;
    answer.maxLength = 50_000;
    answer.value = item.answer;
    answer.addEventListener("input", () => {
      draftRevision++;
      undoHistory = [];
      item.answer = answer.value;
      item.reviewStatus = "needs-review";
      updateReviewStatus(); updateReviewSummary();
      updateControls(); updateBadge(); autosave();
    });

    const reviewDetails = document.createElement("div");
    const reviewLabel = document.createElement("label");
    reviewLabel.className = "field-label";
    reviewLabel.htmlFor = "faq-review-" + index;
    reviewLabel.textContent = "REVIEW STATUS";
    const reviewSelect = document.createElement("select");
    reviewSelect.id = reviewLabel.htmlFor;
    reviewSelect.className = "review-status-select";
    for (const [value, text] of [["needs-review", "Needs review"], ["approved", "Approved"]]) {
      const option = document.createElement("option");
      option.value = value; option.textContent = text; reviewSelect.append(option);
    }
    function updateReviewStatus() { reviewSelect.value = item.reviewStatus; }
    updateReviewStatus();
    reviewSelect.addEventListener("change", () => {
      if (reviewSelect.value === "approved" && (!item.question.trim() || !item.answer.trim())) {
        updateReviewStatus();
        setStatus("Complete the question and answer before approving this FAQ.", "error"); return;
      }
      draftRevision++; undoHistory = [];
      item.reviewStatus = reviewSelect.value === "approved" ? "approved" : "needs-review";
      updateReviewSummary(); autosave();
    });
    const viewButton = makeButton("View source beside answer", "editor-action", () => {
      activeSourceId = item.id; renderSourceViewer(true);
      $("source-viewer").scrollIntoView?.({block: "nearest"});
    });
    reviewDetails.append(reviewLabel, reviewSelect, viewButton);
    const badge = document.createElement("p");
    badge.className = "source-badge";
    function updateBadge() {
      badge.textContent = !item.sources.length ? "Manually added — no source reference" :
        projectTools.edited(item) ? "Edited — recheck against the source" : "Source excerpt available";
    }
    updateBadge();
    reviewDetails.append(badge);
    for (const reference of item.sources) {
      const details = document.createElement("details");
      details.className = "source-details";
      const summary = document.createElement("summary");
      summary.textContent = "Show source · " + reference.section + " · text lines " + reference.startLine + "–" + reference.endLine;
      const pages = pagesForReference(reference);
      if (pages.length) summary.textContent += " · " + pdfPageLabel(pages);
      const excerpt = document.createElement("pre");
      excerpt.textContent = reference.excerpt;
      details.append(summary, excerpt);
      reviewDetails.append(details);
    }
    const similarDetails = document.createElement("div");
    reviewDetails.append(similarDetails);
    function updateSimilarDetails() {
      similarDetails.replaceChildren();
      const related = projectTools.related(items, item);
      if (related.length) {
        const review = document.createElement("details");
        review.className = "similar-review";
        const summary = document.createElement("summary");
        summary.textContent = related.length + " similar question(s) — review details";
        review.append(summary);
        for (const other of related) {
          const row = document.createElement("div");
          const label = document.createElement("p");
          label.textContent = "FAQ " + (items.indexOf(other) + 1) + ": " + other.question;
          row.append(label,
            makeButton("Keep both", "editor-action", () => {
              draftRevision++;
              undoHistory = [];
              item.keptWith.push(other.id); other.keptWith.push(item.id);
              render(); autosave();
            }),
            makeButton("Merge into this FAQ", "editor-action", () => {
              try {
                const merged = projectTools.merge(item, other);
                remember();
                items[items.indexOf(item)] = merged;
                items.splice(items.indexOf(other), 1);
                render(); autosave();
                setStatus("Answers and source references combined. Review the result; Undo restores both FAQs.", "success");
              } catch (error) { setStatus(error.message, "error"); }
            })
          );
          review.append(row);
        }
        similarDetails.append(review);
      }
    }
    reviewUpdaters.push(updateSimilarDetails);
    updateSimilarDetails();
    card.append(heading, questionLabel, question, answerLabel, answer, reviewDetails);
    results.append(card);
  }
  updateReviewSummary();
}

function markdown() {
  return "# " + projectTitle() + "\n\n" + exportItems().map((item) =>
    "## " + item.question.trim() + "\n\n" + item.answer.trim() +
    ($("include-sources").checked ? "\n\n" + referenceText(item) : "")).join("\n\n") + "\n";
}

function referenceText(item) {
  const references = item.sources || [];
  const text = references.map((ref) => "Source: " + ref.section + " (text lines " + ref.startLine + "–" + ref.endLine + ").");
  if (!text.length) text.push("Manually added — no source reference.");
  if (projectTools.edited(item)) text.push("Edited question or answer — recheck against the source.");
  return text.join("\n");
}

function json() {
  return JSON.stringify({
    title: projectTitle(),
    items: exportItems().map((item) => ({
      question: item.question.trim(),
      answer: item.answer.trim(),
      ...($("include-sources").checked ? {sources: item.sources || [], edited: projectTools.edited(item)} : {})
    }))
  }, null, 2) + "\n";
}

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function html() {
  const entries = exportItems().map((item) =>
    '    <section class="faq-item">\n' +
    "      <h2>" + escapeHtml(item.question.trim()) + "</h2>\n" +
    "      <p>" + escapeHtml(item.answer.trim()).replace(/\n/g, "<br>") + "</p>\n" +
    ($("include-sources").checked ? "      <p class=source>" + escapeHtml(referenceText(item)).replace(/\n/g, "<br>") + "</p>\n" : "") +
    "    </section>").join("\n");
  return '<!doctype html>\n<html lang="en">\n<head>\n' +
    '  <meta charset="utf-8">\n' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    "  <title>" + escapeHtml(projectTitle()) + "</title>\n" +
    "  <style>body{font:16px/1.6 system-ui,sans-serif;max-width:800px;margin:48px auto;padding:0 24px;color:#172233}h1{text-align:center}h2{font-size:20px;margin-top:32px}.source{font-size:12px;color:#475569}p{overflow-wrap:anywhere}</style>\n</head>\n<body>\n" +
    "  <main>\n    <h1>" + escapeHtml(projectTitle()) + "</h1>\n" + entries +
    "\n  </main>\n</body>\n</html>\n";
}

function exportData() {
  if (formatSelect.value === "json") return {text: json(), ext: "json", mime: "application/json"};
  if (formatSelect.value === "html") return {text: html(), ext: "html", mime: "text/html"};
  return {text: markdown(), ext: "md", mime: "text/markdown"};
}

function clearDraft() {
  draftRevision++;
  activeDraftRequest++;
  draftButton.disabled = false;
  updateModeText();
  items = [];
  undoHistory = [];
  resetReviewView();
  render();
}

source.addEventListener("input", () => {
  importRevision++;
  setOriginalPdf();
  $("file-input").disabled = false;
  updateCount();
  clearDraft(); autosave();
  setStatus("Source updated. Create a new FAQ draft.");
});
search.addEventListener("input", updateReviewSummary);
$("review-filter").addEventListener("change", updateReviewSummary);
$("clear-filters-btn").addEventListener("click", () => {
  search.value = ""; $("review-filter").value = "all"; updateReviewSummary();
});
$("close-source-btn").addEventListener("click", () => { activeSourceId = null; renderSourceViewer(); });
modeSelect.addEventListener("change", () => {
  updateModeText();
  clearDraft(); autosave();
  setStatus("Mode changed. Create a new draft from your document.");
});
formatSelect.addEventListener("change", updateControls);
exportScope.addEventListener("change", updateControls);

$("sample-btn").addEventListener("click", () => {
  source.value = selectedMode() === "generate" ? generateExample : extractExample;
  importRevision++;
  sourceName = "Example document";
  setOriginalPdf();
  $("project-title").value = selectedMode() === "generate" ? "Team Knowledge FAQ" : "Doc2FAQ";
  $("download-name").value = "example-Doc2FAQ";
  $("file-input").disabled = false;
  updateCount();
  clearDraft(); autosave();
  source.focus();
  setStatus("Example loaded. Create your FAQ draft to preview the results.", "success");
});

addButton.addEventListener("click", () => {
  if (items.length >= MAX_ITEMS) return;
  resetReviewView();
  draftRevision++;
  undoHistory = [];
  items.push(projectTools.normalizeItem({question: "", answer: ""}));
  render(); autosave();
  const field = results.querySelector(".faq-editor:last-child .faq-edit-question");
  field?.focus();
  setStatus("New FAQ added. Complete both fields to enable export.");
});

$("file-input").addEventListener("change", async (event) => {
  const input = event.target;
  const file = input.files?.[0];
  if (!file) return;
  input.value = "";
  const isText = /\.(txt|md)$/i.test(file.name);
  const isDocument = /\.(pdf|docx)$/i.test(file.name);
  if (!isText && !isDocument) {
    setStatus("Choose a .txt, .md, .pdf, or .docx file.", "error");
    return;
  }
  if (file.size === 0) {
    setStatus("The selected file is empty.", "error");
    return;
  }
  if (file.size > (isText ? MAX_TEXT_FILE_BYTES : MAX_UPLOAD_FILE_BYTES)) {
    setStatus(isText
      ? "Text file is too large. The limit is 256 KB."
      : "PDF and DOCX files must not exceed 5 MB.", "error");
    return;
  }

  input.disabled = true;
  const revision = ++importRevision;
  draftRevision++;
  updateControls();
  setStatus(isText ? "Reading text file…" : "Extracting document text on this server…");
  try {
    let text;
    let pages = [];
    if (isText) {
      text = await file.text();
    } else {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/documents/extract", {
        method: "POST", body
      });
      const data = await response.json().catch(() => ({}));
      if (revision !== importRevision) return;
      if (!response.ok) throw new Error(data.message || "Could not read this document.");
      text = data.text;
      if (/\.pdf$/i.test(file.name) && Array.isArray(data.pdfPages)) pages = data.pdfPages;
    }
    if (revision !== importRevision) return;
    if (typeof text !== "string" || !text.trim()) {
      throw new Error("No usable text found. Scanned PDFs need OCR.");
    }
    if (text.length > MAX_CHARS) {
      throw new Error("Extracted text exceeds 50,000 characters.");
    }
    setOriginalPdf(pages, file);
    source.value = text;
    sourceName = file.name.slice(0, 255);
    $("project-title").value = projectTools.sourceTitle(sourceName);
    $("download-name").value = projectTools.defaultDownloadName(sourceName);
    updateCount();
    clearDraft(); autosave();
    setStatus("Loaded " + file.name + ". Review the source text, then create a draft.", "success");
  } catch (error) {
    if (revision === importRevision) setStatus(error.message || "Could not read the selected file.", "error");
  } finally {
    if (revision === importRevision) {
      input.disabled = false;
      updateControls();
    }
  }
});

draftButton.addEventListener("click", async () => {
  const content = source.value;
  if (!content.trim()) {
    setStatus("Add document text or choose a file first.", "error");
    source.focus();
    return;
  }
  if (content.length > MAX_CHARS) {
    setStatus("Document text exceeds the 50,000-character limit.", "error");
    return;
  }

  const mode = selectedMode();
  const generating = mode === "generate";
  const revision = draftRevision;
  const requestId = ++activeDraftRequest;
  const isCurrentDraft = () => revision === draftRevision
    && source.value === content && selectedMode() === mode;
  draftButton.disabled = true;
  draftButton.textContent = generating ? "Generating draft…" : "Extracting pairs…";
  setStatus(generating ? "Building source-grounded FAQ suggestions…" : "Extracting explicit Q&A pairs…");
  try {
    const response = await fetch(generating ? "/api/faqs/generate" : "/api/faqs/preview", {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({content})
    });
    const data = await response.json().catch(() => ({}));
    if (!isCurrentDraft()) return;
    if (!response.ok) throw new Error(data.message || "Could not create an FAQ draft.");
    items = Array.isArray(data.items)
      ? data.items.filter((item) =>
        item && typeof item.question === "string" && typeof item.answer === "string")
        .slice(0, MAX_ITEMS).map(projectTools.normalizeItem)
      : [];
    undoHistory = [];
    resetReviewView();
    render(); autosave();
    setStatus(items.length
      ? "Created " + items.length + " FAQ item(s). Edit and verify before exporting."
      : "No complete Q&A pairs found. Switch to Generate Mode for ordinary documents.",
      items.length ? "success" : "");
  } catch (error) {
    if (isCurrentDraft()) {
      setStatus(error.message || "The FAQ service is unavailable.", "error");
    }
  } finally {
    if (requestId === activeDraftRequest) {
      draftButton.disabled = false;
      updateModeText();
    }
  }
});

copyButton.addEventListener("click", async () => {
  if (!validDraft() || ["pdf", "docx"].includes(formatSelect.value)) return;
  try {
    await navigator.clipboard.writeText(exportData().text);
    setStatus("FAQ draft copied as " + formatSelect.value.toUpperCase() + ".", "success");
  } catch {
    setStatus("Clipboard unavailable. Use the download button instead.", "error");
  }
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url; link.download = filename;
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

downloadButton.addEventListener("click", async () => {
  const entries = exportItems();
  if (!validDraft(entries)) return;
  const format = formatSelect.value;
  const filename = projectTools.downloadFilename($("download-name").value, format);
  const revision = draftRevision;
  const requestId = ++activeExportRequest;
  exporting = true;
  updateControls();
  try {
    if (["pdf", "docx"].includes(format)) {
      const response = await fetch("/api/faqs/export/" + format, {
        method: "POST", headers: {"Content-Type": "application/json"},
        body: JSON.stringify({title: projectTitle(), filename, includeSources: $("include-sources").checked,
          items: entries.map((item) => ({question: item.question.trim(), answer: item.answer.trim(),
            sources: item.sources.map(({section, startLine, endLine}) => ({section, startLine, endLine})),
            edited: projectTools.edited(item)}))})
      });
      if (revision !== draftRevision) return;
      if (!response.ok) {
        const error = await response.json().catch(() => ({}));
        throw new Error(error.message || "Export failed. Please try again.");
      }
      const blob = await response.blob();
      if (revision !== draftRevision) return;
      downloadBlob(blob, filename);
    } else {
      const {text, mime} = exportData();
      downloadBlob(new Blob([text], {type: mime + ";charset=utf-8"}), filename);
    }
    setStatus("Downloaded your " + format.toUpperCase() + " FAQ draft.", "success");
  } catch (error) {
    if (revision === draftRevision) setStatus(error.message || "Download unavailable.", "error");
  } finally {
    if (requestId === activeExportRequest) { exporting = false; updateControls(); }
  }
});

$("project-title").addEventListener("input", autosave);
$("download-name").addEventListener("input", autosave);
$("download-name").addEventListener("change", () => {
  $("download-name").value = projectTools.downloadFilename($("download-name").value, formatSelect.value).replace(/\.[^.]+$/, "");
  autosave();
});
$("clear-document-btn").addEventListener("click", () => {
  clearTimeout(saveTimer);
  importRevision++;
  activeExportRequest++;
  exporting = false;
  source.value = "";
  sourceName = "Pasted text";
  setOriginalPdf();
  exportScope.value = "all";
  $("file-input").value = "";
  $("file-input").disabled = false;
  $("project-input").value = "";
  $("project-title").value = "FAQ draft";
  $("download-name").value = "document-Doc2FAQ";
  $("include-sources").checked = false;
  if ($("export-preview").open) $("export-preview").close();
  $("preview-content").replaceChildren();
  updateCount(); clearDraft();
  try {
    localStorage.removeItem(SAVE_KEY);
    $("save-status").textContent = $("autosave-toggle").checked ? "Autosave on · document cleared" : "Autosave off";
    setStatus("Document and its FAQ draft cleared. Choose a new file to start again.", "success");
  } catch {
    setStatus("Document cleared. Browser storage is unavailable, so its saved copy could not be cleared.", "error");
  }
});
$("open-project-btn").addEventListener("click", () => $("project-input").click());
$("choose-file-btn").addEventListener("click", () => $("file-input").click());
$("save-project-btn").addEventListener("click", () => {
  try {
    downloadBlob(new Blob([projectTools.serialize(currentProject())], {type: "application/json;charset=utf-8"}), "doc2faq-project.json");
    $("save-status").textContent = "Work saved";
    setStatus("Your source and edits are saved. Use Open saved work to continue later.", "success");
  } catch (error) { setStatus(error.message, "error"); }
});
$("project-input").addEventListener("change", async (event) => {
  const input = event.target;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  if (file.size > projectTools.MAX_PROJECT_BYTES) { setStatus("Project files must not exceed 4 MB.", "error"); return; }
  const revision = ++importRevision;
  try {
    const project = projectTools.parse(await file.text());
    if (revision !== importRevision) return;
    if ((source.value || items.length) && !globalThis.confirm("Open this project and replace the current workspace? Save your current project first if needed.")) return;
    applyProject(project);
    setStatus("Project opened. Your edits and references are ready.", "success");
  } catch (error) { if (revision === importRevision) setStatus(error.message, "error"); }
});
$("autosave-toggle").addEventListener("change", () => {
  try {
    if ($("autosave-toggle").checked) {
      localStorage.setItem(AUTOSAVE_KEY, "true"); autosave();
    } else {
      clearTimeout(saveTimer);
      localStorage.removeItem(AUTOSAVE_KEY); localStorage.removeItem(SAVE_KEY);
      $("save-status").textContent = "Autosave off";
    }
  } catch { $("save-status").textContent = "Browser storage unavailable. Use Save work."; }
});
$("clear-saved-btn").addEventListener("click", () => {
  if (!globalThis.confirm("Clear the data saved in this browser? Your current document and FAQ draft will stay open.")) return;
  clearTimeout(saveTimer);
  try {
    localStorage.removeItem(SAVE_KEY); localStorage.removeItem(AUTOSAVE_KEY);
    $("autosave-toggle").checked = false;
    $("save-status").textContent = "Saved data cleared; current workspace stays open";
  } catch { $("save-status").textContent = "Could not clear browser storage."; }
});
$("undo-btn").addEventListener("click", () => {
  if (!undoHistory.length) return;
  draftRevision++;
  items = JSON.parse(undoHistory.pop());
  render(); autosave();
  setStatus("Previous removal or merge undone.", "success");
});
$("preview-btn").addEventListener("click", () => {
  const entries = exportItems();
  if (!validDraft(entries)) return;
  $("preview-title").textContent = "Export preview · " + entries.length + (entries.length === 1 ? " FAQ" : " FAQs");
  const content = $("preview-content");
  content.replaceChildren();
  const title = document.createElement("h1"); title.textContent = projectTitle(); content.append(title);
  for (const item of entries) {
    const heading = document.createElement("h2"); heading.textContent = item.question.trim();
    const answer = document.createElement("p"); answer.textContent = item.answer.trim();
    content.append(heading, answer);
    if ($("include-sources").checked) {
      const reference = document.createElement("p"); reference.className = "preview-source";
      reference.textContent = referenceText(item); content.append(reference);
    }
  }
  $("export-preview").showModal();
});
$("close-preview-btn").addEventListener("click", () => $("export-preview").close());

restoreSavedProject();
updateModeText();
updateCount();
render();
