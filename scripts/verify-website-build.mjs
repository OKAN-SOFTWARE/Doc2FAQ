import assert from 'node:assert/strict';
import {readFile, stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'website-dist');
const home = await readFile(path.join(output, 'index.html'), 'utf8');
const demo = await readFile(path.join(output, 'demo/index.html'), 'utf8');

assert.match(home, /href="\.\/demo\/"/, 'Homepage opens its sibling demo');
assert.match(home, /href="\.\/styles\.css"/, 'Homepage loads styles relative to subdirectory');
assert.match(home, /<details class="mobile-nav">/, 'Mobile visitors can open homepage navigation');
assert.doesNotMatch(home, /href="\/(?:demo\/|styles\.css|)"/, 'No domain-root homepage links');
assert.match(home, /id="whats-new"/, 'Homepage includes the release notes preview');
assert.match(home, /v0\.6\.0 AVAILABLE/, 'Published version is visibly labeled');
assert.match(home, /Released December 1, 2026/, 'Release date is explicit');
assert.match(home, /Java 21–26/, 'Homepage reflects the required compatibility matrix');
assert.match(home, /v0\.6\.0 Java app and Windows ZIP are ready to download/, 'Current release downloads are identified accurately');
assert.match(home, /releases\/tag\/v0\.6\.0/, 'Homepage links directly to the published release');
const pom = await readFile(path.join(root, 'pom.xml'), 'utf8');
const version = pom.match(/<artifactId>doc2faq<\/artifactId>\s*<version>([^<]+)<\/version>/)[1];
const demoHeader = demo.match(/<header class="site-header">([\s\S]*?)<\/header>/)?.[1];
assert.ok(demoHeader, 'Demo includes the site header');
assert.match(demoHeader, /class="demo-nav-link" href="\.\.\/"><span>Doc2FAQ Homepage<\/span>/, 'Header navigation links to the homepage');
assert.match(demoHeader, /<span>GITHUB<\/span>/, 'Header navigation includes the GitHub link');
assert.match(demoHeader, /<span>Download Java app<\/span>/, 'Header navigation includes the Java download');
assert.doesNotMatch(demo, /class="retro-nav"|PROJECT HOMEPAGE ↗|Explore source/, 'Demo omits the duplicate navigation links');
assert.equal((demo.match(/class="demo-navigation"/g) || []).length, 1, 'Demo includes one project navigation');
assert.ok(demo.includes(`releases/tag/v${version}"`), 'Demo download links to the matching release');
assert.ok(demo.includes(`<span>Doc2FAQ · v${version}</span>`), 'Demo footer reflects the project version');
assert.match(demo, /href="https:\/\/okantiktas\.com\/">Built by OKAN tiktas/, 'Footer credit links to the portfolio');
assert.doesNotMatch(demo, /Built for clarity|© 2026 Okan Tiktas/, 'Old footer copy is removed');
assert.doesNotMatch(demo, /class="preview-pill"/, 'Demo header omits the workspace badge');
assert.doesNotMatch(demo, /WELCOME TO DOC2FAQ|WELCOME TO THE DOC2FAQ PLAYGROUND/, 'Demo hero omits the welcome line');
assert.match(demo, /id="file-input"/, 'File import remains available');
assert.match(demo, /id="export-format"/, 'FAQ export remains available');
assert.match(demo, /id="export-scope"/, 'Approved-only export scope is available');
assert.match(demo, /id="source-pdf-pages"/, 'Original PDF page links have a place in the source viewer');
assert.match(demo, /<option value="pdf" selected>PDF<\/option>/, 'PDF is the first and default export');
assert.match(demo, /<option value="docx">Word \(\.docx\)<\/option>/, 'DOCX is the next export');
assert.match(demo, /href="\.\/retro\.css\?v=/, 'Demo uses the approved retro theme');

const homepageStyles = await readFile(path.join(output, 'styles.css'), 'utf8');
const demoStyles = await readFile(path.join(output, 'demo/retro.css'), 'utf8');
assert.match(homepageStyles, /@media\(max-width:480px\)/, 'Homepage includes narrow-phone rules');
assert.match(homepageStyles, /\.mobile-nav\[open\]/, 'Mobile navigation has an open state');
assert.match(demoStyles, /\/\* Mobile workspace:/, 'Workspace includes mobile layout rules');
assert.match(demoStyles, /\.project-toolbar\{display:grid/, 'Mobile workspace stacks saved-work controls');
assert.match(demoStyles, /\.result-actions\{grid-template-columns:/, 'Mobile exports remain reachable');

for (const name of ['styles.css', 'retro.css', 'app.js', 'engine.js', 'documents.js', 'project.js', 'background.js']) {
  const file = path.join(output, 'demo', name);
  assert.ok((await stat(file)).size > 0, `Missing generated demo asset: ${name}`);
}
for (const name of ['DejaVuSans.ttf', 'DejaVuSans-Bold.ttf', 'LICENSE-DejaVu.txt']) {
  const fontAsset = path.join(output, 'demo/fonts', name);
  assert.ok((await stat(fontAsset)).size > 0, `Missing Unicode PDF font asset: ${name}`);
}
const documents = await readFile(path.join(output, 'demo/documents.js'), 'utf8');
assert.match(documents, /registerFontkit\(fonts\.fontkit\)/, 'PDF export registers the custom font engine');
assert.match(documents, /DejaVuSans\.ttf/, 'PDF export uses bundled Unicode fonts');
console.log('Website homepage, demo routes, export defaults and assets verified.');
