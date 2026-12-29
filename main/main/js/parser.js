// ==========================================================================
// NOTEKA — Smart Input Parser (JSON · TSV · CSV · Lines)
// ES Module độc lập: không DOM, không thư viện ngoài
// ==========================================================================

const DEFAULT_TOPIC = 'Chưa phân loại';
const DEFAULT_POS = 'Từ vựng';

const LIST_SPLIT = /[\n;|,，、]+/;
const EXAMPLE_SPLIT = /[\n|]+/;
const LIST_FIELDS = new Set(['collocations', 'examples', 'related']);

const BULLET = /^(?:[-*•+–]|\d{1,3}[.)、])\s+/;
const SEPARATOR = /\s*\t\s*|\s*\|\s*|\s+[-–—=]\s+|\s*[:：]\s*/;

const PHONETIC_HINT = /^\/.+\/$|^\[.+\]$|[ˈˌːəɪʊɛɔæŋʃʒθðɑɒʌɜāīūēō]/;
const KANA_ONLY = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u;
const NON_LATIN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Cyrillic}]/u;

const POS_TAGS = new Map([
  ['n', 'Danh từ'], ['noun', 'Danh từ'],
  ['v', 'Động từ'], ['verb', 'Động từ'],
  ['adj', 'Tính từ'], ['adv', 'Trạng từ'],
  ['prep', 'Giới từ'], ['conj', 'Liên từ'],
  ['pron', 'Đại từ'], ['phr', 'Cụm từ']
]);
const GENDER_TAGS = new Set(['n.m', 'n.f', 'nm', 'nf', 'm', 'f']);

const FIELD_ALIASES = {
  term: ['term', 'word', 'front', 'vocabulary', 'từ', 'từ vựng', 'thuật ngữ'],
  meaning: ['meaning', 'definition', 'back', 'translation', 'nghĩa', 'định nghĩa', 'nghĩa tiếng việt'],
  phonetic: ['phonetic', 'pronunciation', 'ipa', 'reading', 'romaji', 'phiên âm', 'cách đọc'],
  extra: ['extra', 'gender', 'giống', 'giống từ', 'lượng từ'],
  pos: ['pos', 'part of speech', 'type', 'loại từ', 'từ loại'],
  topic: ['topic', 'category', 'chủ đề'],
  subtopic: ['subtopic', 'sub topic', 'nhánh con', 'chủ đề con'],
  nuance: ['nuance', 'note', 'notes', 'sắc thái', 'ghi chú'],
  collocations: ['collocations', 'collocation', 'cụm từ'],
  examples: ['examples', 'example', 'ví dụ', 'câu ví dụ'],
  related: ['related', 'synonyms', 'từ liên quan']
};

const headerKey = (value) =>
  String(value ?? '').normalize('NFC').toLowerCase().replace(/[\s_-]+/g, '');

const ALIAS_TO_FIELD = new Map(
  Object.entries(FIELD_ALIASES).flatMap(([field, names]) =>
    names.map((name) => [headerKey(name), field])
  )
);

// ---------- CHUẨN HÓA ----------
function clean(value) {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean).join('; ');
  if (value === null || value === undefined || typeof value === 'object') return '';
  return String(value).normalize('NFC').trim();
}

function toList(value, splitter) {
  const items = Array.isArray(value) ? value : clean(value).split(splitter);
  return items.map(clean).filter(Boolean);
}

function assignField(data, field, value) {
  if (LIST_FIELDS.has(field)) {
    const splitter = field === 'examples' ? EXAMPLE_SPLIT : LIST_SPLIT;
    data[field] = [...(data[field] || []), ...toList(value, splitter)];
  } else if (!data[field]) {
    data[field] = clean(value);
  }
}

// Đúng bộ field mà analyzeImportPayload đang đọc
function makeItem(data, fallbackTopic) {
  return {
    term: clean(data.term),
    phonetic: clean(data.phonetic),
    extra: clean(data.extra),
    pos: clean(data.pos) || DEFAULT_POS,
    topic: clean(data.topic) || fallbackTopic,
    subtopic: clean(data.subtopic),
    meaning: clean(data.meaning),
    nuance: clean(data.nuance),
    collocations: toList(data.collocations || [], LIST_SPLIT),
    examples: toList(data.examples || [], EXAMPLE_SPLIT),
    related: toList(data.related || [], LIST_SPLIT)
  };
}

function createCollector(fallbackTopic) {
  const items = [];
  const warnings = [];
  const seen = new Set();

  const warn = (reason, line = null, raw = '') => {
    warnings.push({ line, reason, raw: String(raw).slice(0, 120) });
  };

  const add = (data, line, raw) => {
    const item = makeItem(data, fallbackTopic);
    if (!item.term) return warn('Thiếu từ vựng, đã bỏ qua', line, raw);
    if (!item.meaning) return warn('Thiếu nghĩa, đã bỏ qua', line, raw);

    // commitImport không tự lọc trùng trong cùng một lô nên phải lọc ở đây
    const key = JSON.stringify([item.term, item.meaning, item.topic].map((v) => v.toLowerCase()));
    if (seen.has(key)) return warn('Trùng hệt mục phía trên, đã bỏ qua', line, raw);
    seen.add(key);
    items.push(item);
  };

  return { items, warnings, warn, add };
}

// ---------- DÒNG NHÓM & PHIÊN ÂM ----------
function matchGroup(line) {
  const text = line.trim();
  const match = /^#{1,6}[ \t]+([^\t]+)$/.exec(text) || /^\[([^[\]\t]+)\]\s*:?$/.exec(text);
  if (!match) return null;
  const [topic, ...rest] = match[1].split(/\s*(?:->|>|→)\s*/);
  return { topic: clean(topic), subtopic: clean(rest.join(' > ')) };
}

function applyGroup(data, group) {
  if (data.topic) return;
  data.topic = group.topic;
  data.subtopic = data.subtopic || group.subtopic;
}

function isPhonetic(term, value) {
  const text = clean(value);
  return (
    PHONETIC_HINT.test(text) ||
    KANA_ONLY.test(text) ||
    (NON_LATIN.test(term) && /^[a-z][a-z' ·-]*$/.test(text))
  );
}

// ---------- JSON ----------
function unwrapFence(text, warn) {
  const blocks = [...text.matchAll(/^[ \t]*```[\w-]*[ \t]*\n([\s\S]*?)^[ \t]*```[ \t]*$/gm)];
  if (blocks.length) {
    if (blocks.length > 1) warn('Có nhiều khối code, chỉ đọc khối đầu tiên');
    const [first] = blocks;
    return {
      body: first[1].replace(/\n$/, ''),
      offset: text.slice(0, first.index).split('\n').length
    };
  }
  // Fence mở nhưng không đóng (AI trả lời bị cắt)
  const opening = /^\s*```[\w-]*[ \t]*\n?/.exec(text);
  const body = text.slice(opening ? opening[0].length : 0).replace(/\n?[ \t]*```\s*$/, '');
  return { body, offset: opening ? opening[0].split('\n').length - 1 : 0 };
}

function extractJson(body) {
  const trimmed = body.trim();
  if (/^\{/.test(trimmed) || /^\[\s*[[{"\]]/.test(trimmed)) return trimmed;
  // Có lời dẫn phía trước mảng JSON
  const match = /^[ \t]*\[\s*\{/m.exec(body);
  return match ? body.slice(match.index).trim() : null;
}

function stripTrailingCommas(source) {
  let output = '';
  let inString = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inString) {
      output += char;
      if (char === '\\') {
        i += 1;
        output += source[i] ?? '';
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') inString = true;
    if (char === ',') {
      let next = i + 1;
      while (/\s/.test(source[next] ?? '')) next += 1;
      if (source[next] === ']' || source[next] === '}') continue;
    }
    output += char;
  }
  return output;
}

function tryParse(source) {
  try {
    return { ok: true, value: JSON.parse(source) };
  } catch {
    return { ok: false, value: null };
  }
}

function salvageObjects(source) {
  const found = [];
  const stack = [];
  let inString = false;

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inString) {
      if (char === '\\') i += 1;
      else if (char === '"' || char === '\n') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') stack.push(i);
    else if (char === '}' && stack.length) found.push(source.slice(stack.pop(), i + 1));
  }
  return { found, unclosed: stack.length };
}

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function mapRecord(record) {
  const data = {};
  for (const [key, value] of Object.entries(record)) {
    const field = ALIAS_TO_FIELD.get(headerKey(key));
    if (field) assignField(data, field, value);
  }
  return data;
}

function parseJson(source, { add, warn }) {
  const cleaned = stripTrailingCommas(source);
  let result = tryParse(cleaned);
  if (!result.ok) result = tryParse(cleaned.slice(0, cleaned.lastIndexOf(']') + 1));

  let records;
  if (result.ok) {
    const { value } = result;
    records = Array.isArray(value)
      ? value
      : Object.values(value || {}).find((v) => Array.isArray(v) && v.some(isObject)) ?? [value];
  } else {
    const { found, unclosed } = salvageObjects(cleaned);
    records = found.map((chunk) => tryParse(chunk).value);
    warn('JSON lỗi cú pháp, chỉ lấy các object còn đọc được');
    if (unclosed) warn('Có object bị cắt dở, có thể AI chưa trả lời hết');
  }

  records.forEach((record, index) => {
    const raw = JSON.stringify(record);
    if (!isObject(record)) return warn(`Mục #${index + 1} không phải object hợp lệ`, null, raw);
    add(mapRecord(record), null, raw);
  });
}

// ---------- TSV / CSV ----------
function isFieldEnd(text, index, delimiter) {
  let i = index;
  while (text[i] === ' ') i += 1;
  return i >= text.length || text[i] === delimiter || text[i] === '\n';
}

function findClosingQuote(text, from, delimiter) {
  for (let i = from; i < text.length; i += 1) {
    if (text[i] !== '"') continue;
    if (i === from && isFieldEnd(text, i + 1, delimiter)) return i;
    if (text[i + 1] === '"') {
      i += 1;
      continue;
    }
    if (isFieldEnd(text, i + 1, delimiter)) return i;
  }
  return -1;
}

function parseDelimited(text, delimiter) {
  const rows = [];
  let cells = [];
  let field = '';
  let line = 1;
  let startLine = 1;
  let startIndex = 0;

  const endRow = (endIndex) => {
    cells.push(field);
    if (cells.some((c) => c.trim())) {
      rows.push({ cells, line: startLine, raw: text.slice(startIndex, endIndex) });
    }
    cells = [];
    field = '';
  };

  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"' && !field.trim()) {
      const close = findClosingQuote(text, i + 1, delimiter);
      if (close !== -1) {
        const inner = text.slice(i + 1, close);
        field = inner.replace(/""/g, '"');
        line += inner.split('\n').length - 1;
        i = close;
        while (text[i + 1] === ' ') i += 1;
        continue;
      }
      // Không có ngoặc đóng: coi là ký tự thường
    }
    if (char === delimiter) {
      cells.push(field);
      field = '';
    } else if (char === '\n') {
      endRow(i);
      line += 1;
      startLine = line;
      startIndex = i + 1;
    } else {
      field += char;
    }
  }
  endRow(text.length);
  return rows;
}

function readHeader(cells) {
  const fields = cells.map((cell) => ALIAS_TO_FIELD.get(headerKey(cell)) || null);
  if (!fields.includes('term')) return null;
  const allKnown = cells.every((cell, i) => !cell.trim() || fields[i]);
  return fields.includes('meaning') || allKnown ? fields : null;
}

function parseTable(body, delimiter, offset, { add, warn }) {
  let group = { topic: '', subtopic: '' };
  let header = null;
  let headerChecked = false;

  for (const row of parseDelimited(body, delimiter)) {
    const line = row.line + offset;
    const marker = matchGroup(row.raw);
    if (marker) {
      group = marker;
      continue;
    }

    const cells = row.cells.map((c) => c.trim());
    if (!headerChecked) {
      headerChecked = true;
      header = readHeader(cells);
      if (header) continue;
    }

    const data = {};
    if (header) {
      header.forEach((field, i) => {
        if (field && cells[i]) assignField(data, field, cells[i]);
      });
      if (cells.slice(header.length).some(Boolean)) {
        warn('Thừa cột so với tiêu đề, kiểm tra dấu ngoặc kép', line, row.raw);
      }
    } else {
      const [term = '', meaning = '', third = ''] = cells;
      data.term = term;
      data.meaning = meaning;
      if (third) data[isPhonetic(term, third) ? 'phonetic' : 'topic'] = third;
      if (cells.slice(3).some(Boolean)) {
        warn('Không có dòng tiêu đề nên chỉ đọc 3 cột đầu', line, row.raw);
      }
    }

    applyGroup(data, group);
    add(data, line, row.raw);
  }
}

// ---------- LINES ----------
function maskGroups(line) {
  const fill = (match) => '_'.repeat(match.length);
  return line
    .replace(/\([^()]*\)|（[^（）]*）|\[[^[\]]*\]|"[^"]*"/g, fill)
    .replace(/(^|\s)(\/[^/\n]+\/)/g, (_, lead, group) => lead + fill(group));
}

function findSeparator(line) {
  const match = SEPARATOR.exec(maskGroups(line));
  return match ? { index: match.index, length: match[0].length, token: match[0].trim() } : null;
}

function parseHead(head) {
  const data = {};
  const phonetics = [];
  const trailing = /\s*(\([^()]*\)|（[^（）]*）|\/[^/]+\/|\[[^[\]]*\])$/;
  let term = head.trim();
  let match = trailing.exec(term);

  while (match && match.index > 0) {
    const group = match[1];
    const inner = group.slice(1, -1).trim();
    const isParen = group.startsWith('(') || group.startsWith('（');
    const tag = inner.toLowerCase().replace(/\.$/, '');

    if (isParen && POS_TAGS.has(tag)) data.pos = POS_TAGS.get(tag);
    else if (isParen && GENDER_TAGS.has(tag)) data.extra = inner;
    else if (inner) phonetics.unshift(isParen ? inner : group);

    term = term.slice(0, match.index).trim();
    match = trailing.exec(term);
  }

  data.term = term.replace(/^\*\*(.+)\*\*$/, '$1');
  data.phonetic = phonetics.join(' ');
  return data;
}

function parseLines(body, offset, { add, warn }) {
  let group = { topic: '', subtopic: '' };

  body.split('\n').forEach((rawLine, index) => {
    const line = index + 1 + offset;
    const text = rawLine.trim();
    if (!text || /^[-=*_]{3,}$/.test(text)) return;

    const marker = matchGroup(text);
    if (marker) {
      group = marker;
      return;
    }

    const content = text.replace(BULLET, '');
    const separator = findSeparator(content);
    if (!separator) return warn('Không thấy dấu ngăn cách (- : |)', line, rawLine);

    const data = parseHead(content.slice(0, separator.index));
    const rest = content.slice(separator.index + separator.length).trim();

    if (separator.token === '|') {
      const [meaning = '', third = '', ...others] = rest.split('|').map((p) => p.trim());
      data.meaning = meaning;
      if (third) {
        if (isPhonetic(data.term, third)) data.phonetic = data.phonetic || third;
        else data.topic = third;
      }
      if (others.some(Boolean)) warn('Chỉ đọc 3 phần đầu của dòng', line, rawLine);
    } else {
      data.meaning = rest;
    }

    applyGroup(data, group);
    add(data, line, rawLine);
  });
}

// ---------- NHẬN DIỆN ĐỊNH DẠNG ----------
function detectDelimiter(body) {
  const lines = body.split('\n').filter((l) => l.trim() && !matchGroup(l));
  if (!lines.length) return null;
  if (lines.filter((l) => l.includes('\t')).length * 2 >= lines.length) return '\t';

  for (const delimiter of [',', ';']) {
    const cells = parseDelimited(lines[0], delimiter)[0]?.cells;
    if (cells && cells.length > 1 && readHeader(cells)) return delimiter;
  }

  let comma = 0;
  let semicolon = 0;
  let typed = 0;
  for (const line of lines) {
    const content = line.trim().replace(BULLET, '');
    const masked = maskGroups(content);
    const separator = findSeparator(content);
    const at = masked.indexOf(',');

    if (separator && (at === -1 || separator.index < at || /\s/.test(masked[at + 1] || ''))) typed += 1;
    else if (at !== -1) comma += 1;
    else if (masked.includes(';')) semicolon += 1;
  }

  if (comma > typed) return ',';
  return semicolon > typed && semicolon > comma ? ';' : null;
}

// ---------- HÀM CHÍNH ----------
export function parseSmartInput(rawText, { defaultTopic = DEFAULT_TOPIC } = {}) {
  const collector = createCollector(clean(defaultTopic) || DEFAULT_TOPIC);
  const text = String(rawText ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  let format = null;

  if (!text.trim()) {
    collector.warn('Nội dung trống');
  } else {
    const { body, offset } = unwrapFence(text, collector.warn);
    const json = extractJson(body);

    if (json !== null) {
      format = 'json';
      parseJson(json, collector);
    } else {
      const delimiter = detectDelimiter(body);
      if (delimiter) {
        format = delimiter === '\t' ? 'tsv' : 'csv';
        parseTable(body, delimiter, offset, collector);
      } else {
        format = 'lines';
        parseLines(body, offset, collector);
      }
    }

    if (!collector.items.length && !collector.warnings.length) {
      collector.warn('Không tìm thấy từ vựng nào');
    }
  }

  return { format, items: collector.items, warnings: collector.warnings };
}
