# Browser demo and website deployment

I built the browser demo so you can try Doc2FAQ without installing Java. On my site, you can open a document, draft FAQs, check each answer against its source, and export the result. Start at the [Doc2FAQ homepage](https://okantiktas.com/projects/doc2faq/) or go straight to the [browser demo](https://okantiktas.com/projects/doc2faq/demo/).

I keep the older [portfolio link](https://okantiktas.com/project/doc2faq/) working as a redirect to the homepage. I document the shared visual style in the [design system](DESIGN-SYSTEM.md).

## What visitors can try

The demo and Java app share the review workspace. I use simpler drafting rules in the browser, so the two versions can suggest different questions from the same document. The live demo can also include changes that ship in a later Java release.

| Capability | Browser demo | Local Java app |
| --- | --- | --- |
| Paste text or import TXT/Markdown | Drafts in your browser | Drafts on your local Java server |
| Extract existing questions and answers | JavaScript extraction rules | Java extraction service |
| Suggest questions from sections | Markdown heading rules | Java generation service with broader rules |
| Review and edit the draft | Source viewer, editing, reordering, duplicate review, approvals, search, and filters | Same workspace controls |
| Trace a PDF answer | Original PDF page numbers and links while the PDF is loaded | References to extracted-text lines |
| Choose what to export | All FAQs or Approved only | All FAQs or Approved only |
| Save or reopen work | Reads project schemas 1 and 2, saves schema 2, and offers optional browser autosave | Same project formats and autosave option |
| Export Markdown, JSON, or HTML | Browser downloads | Browser downloads |
| Import and export PDF or DOCX | PDF.js and Word XML for import. PDF-LIB and docx for export | PDFBox and Apache POI |
| OCR, external AI, accounts, and billing | Unavailable | Unavailable |

### PDF and Word in the browser

I process PDF and Word files on your device. Both formats have a **5 MB** upload limit and a **50,000-character** extracted-text limit. PDFs can have up to **50 pages**. DOCX files can contain up to **1,000 archive entries**, and the main XML part can expand to **8 MB**. Use a text-based, unlocked PDF or a modern `.docx` file. Scanned PDFs need OCR first.

For Word imports, I read paragraphs and tables from the main document. I map Word’s Heading 1–6 styles to Markdown section headings at levels 2–6, so Heading 1 is treated as a section. Headers, footers, images, and complex layouts may be lost during extraction.

Browser PDF exports embed regular and bold DejaVu Sans font subsets, which cover Turkish, extended Latin, IPA, and many mathematical symbols. If the PDF font cannot display a character, the demo suggests Word, which preserves Unicode. Both formats follow **Export scope** and can include extracted-text references.

When reviewing an answer, select **View source beside answer** to open the relevant page of the original PDF while the file is loaded. Saved projects keep extracted text and page numbers. When you reopen a project, the page numbers still appear as labels.

### Where your document goes

I built the demo so your document, pasted text, and draft stay in your browser. My site serves the page and bundled DejaVu fonts. Your browser loads version-pinned PDF.js, PDF-LIB, fontkit, JSZip, and docx code from jsDelivr when it needs those libraries. The first load needs an internet connection. If a library fails to load, the workspace stays open so you can retry. See the [third-party library list](../web-demo/THIRD-PARTY.md).

If you turn on autosave, the browser stores your source text and draft locally. Downloaded project files also contain your source text. On a shared device, use **Clear saved data** when you’re done.

## Build and keep it synchronized

I run these commands from the Doc2FAQ repository root with Node.js.

```sh
node --test src/test/js/*.test.cjs
node scripts/build-website.mjs
node scripts/verify-website-build.mjs
```

The build uses the app’s frontend, project validator, styles, and background to generate `demo-dist/`. It replaces Java requests with the browser adapter in `web-demo/engine.js` and handles document import and binary exports in `web-demo/documents.js`. The demo uses relative asset paths and content hashes so updated assets get new URLs. Its footer version and Java download link come from the Maven project version. The Java app shares the visual theme and keeps its own processing code.

The final output is `website-dist/`, which includes the project homepage and the `demo/` subdirectory. Both output folders are ignored by Git. The build adjusts internal links for the `/projects/doc2faq/` location on my site.

To publish, I copy **the contents of `website-dist/`** into `projects/doc2faq/` in my private `OKAN-SOFTWARE/okantiktas.com` repository. I keep the `demo/` folder, preserve the existing `project/doc2faq/index.html` redirect and visible fallback link, and leave the rest of the portfolio and its activity scripts outside this update. The portfolio’s Doc2FAQ card can point to the project homepage.

Hostinger picks up changes from the portfolio’s `main` branch. I check the public URLs after the deploy so I know visitors are seeing the new build. This is a static deployment and needs no DNS changes. I distribute the Java app separately through [GitHub Releases](https://github.com/OKAN-SOFTWARE/Doc2FAQ/releases).

## Verify before publishing

- Open the project homepage, the older portfolio route, and the live demo. Check the homepage, GitHub, and Java download links. Confirm the demo footer shows the version linked by the download.
- Run the examples and try pasted text and TXT/Markdown imports in both drafting modes. Check that references match the original text and that highlights stay in place while you type, including on mobile.
- Approve an answer, then save and reopen the project. Repeat with autosave and a page reload. Check that editing or merging an approved answer resets its approval.
- Combine search and review filters. Change **Export scope** and check that the preview and downloaded files include the selected FAQs in draft order.
- Open real PDF and Word files. Follow an original PDF page link, then open PDF and Word exports. Check page breaks, source references, long words or URLs, Unicode in Word, and the PDF warning for unsupported characters.
- Try invalid, oversized, protected, scanned, and over-limit PDFs. Failed imports should preserve the open workspace. Clear or edit the source during processing and check that late results and downloads are discarded.
- Verify that document text stays plain text in the rendered UI and that drafting sends no requests to an FAQ server.
- Check the layout on desktop and narrow screens, and test keyboard navigation and reduced motion.
