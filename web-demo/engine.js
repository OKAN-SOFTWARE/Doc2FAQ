/* Browser-only demonstration rules. The Java services remain the full application's engine. */
(function (root) {
  'use strict';
  const splitLines = text => text.split(/\r\n|[\n\r\v\f\u0085\u2028\u2029]/);
  const questionPrefix = /^(?:#{1,6}\s+|(?:Q|Question):\s*)/i;
  const headingPrefix = /^#{1,6}\s+/;
  const phrasing = new Map([
    ['services', 'What services are included?'],
    ['support', 'Where can I get support?'],
    ['team responsibilities', 'What are the team responsibilities?'],
    ['knowledge sharing', 'How is knowledge shared?'],
    ['technical skills', 'Which skills and technologies are listed?'],
    ['paid time off', 'How does paid time off work?'],
    ['system requirements', 'What are the system requirements?'],
    ['installation', 'How do I install the product?'],
    ['eligibility', 'Who is eligible?'],
    ['exceptions', 'What exceptions apply?']
  ]);
  function questionFrom(line) {
    const prefix = questionPrefix.exec(line);
    const question = prefix && line.endsWith('?') ? line.slice(prefix[0].length).trim() : '';
    return question.length > 1 ? question : '';
  }
  function draft(content, mode) {
    if (typeof content !== 'string' || !content.trim()) throw new Error('Add document text first.');
    if (content.length > 50000) throw new Error('Document text exceeds 50,000 characters.');
    const lines = splitLines(content), items = [], seen = new Set();
    function add(question, start, end, answerLines, section = question) {
      const answer = answerLines.join(' ').trim();
      question = question.slice(0, 500);
      const key = question.toLowerCase() + '\n' + answer.toLowerCase();
      if (!answer || !question || seen.has(key) || items.length >= 30) return;
      seen.add(key);
      items.push({question, answer, source: {section, startLine: start + 1, endLine: end + 1,
        excerpt: lines.slice(start, end + 1).join('\n')}});
    }
    let question = null, start = 0, end = 0, answer = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      const nextQuestion = questionFrom(line);
      if (nextQuestion) {
        add(question || '', start, end, answer);
        question = nextQuestion; start = end = i; answer = [];
      } else if (line.startsWith('#')) {
        add(question || '', start, end, answer); question = null; answer = [];
      } else if (question && line) {
        const value = line.replace(/^(?:A|Answer):\s*/i, '').trim();
        if (value) { answer.push(value); end = i; }
      }
    }
    add(question || '', start, end, answer);
    if (mode === 'generate') {
      const sections = lines.map((line, i) => ({line: line.trim(), i}))
        .filter(({line}) => headingPrefix.test(line) || questionFrom(line));
      for (const [j, heading] of sections.entries()) {
        if (!headingPrefix.test(heading.line)) continue;
        const label = heading.line.replace(headingPrefix, '').trim();
        if (heading.line.startsWith('# ') || questionFrom(heading.line) || /^faq\b/i.test(label)) continue;
        let finish = (sections[j + 1]?.i ?? lines.length) - 1;
        while (finish > heading.i && !lines[finish].trim()) finish--;
        const body = lines.slice(heading.i + 1, finish + 1).map(line => line.trim()).filter(Boolean);
        const suggestion = phrasing.get(label.toLowerCase()) ?? 'What should I know about ' + label + '?';
        add(suggestion, heading.i, finish, body, label);
      }
      if (!sections.some(({line}) => headingPrefix.test(line)) && !items.length) {
        let first = lines.findIndex(line => line.trim()), last = lines.length - 1;
        while (last > first && !lines[last].trim()) last--;
        add('What does this document explain?', first, last, lines.slice(first, last + 1).map(line => line.trim()).filter(Boolean));
      }
    }
    return {items, count: items.length, notice: 'Browser demo: simplified text rules; review every answer.'};
  }
  const api = {draft, async request(url, options) {
    if (!['/api/faqs/preview', '/api/faqs/generate'].includes(url)) {
      if (root.Doc2FaqDocuments) return root.Doc2FaqDocuments.request(url, options);
      return {ok: false, json: async () => ({message: 'Document tools are unavailable. Please reload the page.'})};
    }
    try {
      const data = draft(JSON.parse(options.body).content, url.endsWith('/generate') ? 'generate' : 'extract');
      return {ok: true, json: async () => data};
    } catch (error) { return {ok: false, json: async () => ({message: error.message})}; }
  }};
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Doc2FaqDemo = api;
})(globalThis);
