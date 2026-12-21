/** A small markdown parser for assistant replies: block structure plus inline styles, no HTML. */

export interface Span {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
  href?: string;
}

export interface ListItem {
  spans: Span[];
  depth: number;
  /** "1." for ordered items, null for bullets. */
  number: string | null;
}

export type Block =
  | { type: 'heading'; level: number; spans: Span[] }
  | { type: 'paragraph'; spans: Span[] }
  | { type: 'list'; items: ListItem[] }
  | { type: 'quote'; spans: Span[] }
  | { type: 'rule' }
  | { type: 'table'; header: Span[][]; rows: Span[][][] };

type Style = Omit<Span, 'text'>;

const CODE = /^`([^`\n]+)`/;
const LINK = /^\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/;
const BOLD = /^(\*\*|__)(\S[\s\S]*?\S|\S)\1(?![*_])/;
const ITALIC = /^(\*|_)(\S[^*_\n]*?\S|\S)\1(?![*_\w])/;

export function parseInline(source: string, style: Style = {}): Span[] {
  const out: Span[] = [];
  let buffer = '';
  const flush = () => {
    if (buffer) out.push({ text: buffer, ...style });
    buffer = '';
  };
  let index = 0;
  while (index < source.length) {
    const rest = source.slice(index);
    const previous = index > 0 ? source[index - 1] : ' ';
    let match: RegExpExecArray | null;
    if ((match = CODE.exec(rest))) {
      flush();
      out.push({ text: match[1], ...style, code: true });
    } else if ((match = LINK.exec(rest))) {
      flush();
      out.push(...parseInline(match[1], { ...style, href: match[2] }));
    } else if ((match = BOLD.exec(rest)) && !/\w/.test(previous)) {
      flush();
      out.push(...parseInline(match[2], { ...style, bold: true }));
    } else if ((match = ITALIC.exec(rest)) && !/\w/.test(previous)) {
      flush();
      out.push(...parseInline(match[2], { ...style, italic: true }));
    } else {
      buffer += source[index];
      index += 1;
      continue;
    }
    index += match[0].length;
  }
  flush();
  return merge(out);
}

function merge(spans: Span[]): Span[] {
  const out: Span[] = [];
  for (const span of spans) {
    const last = out[out.length - 1];
    if (last && last.bold === span.bold && last.italic === span.italic && last.code === span.code && last.href === span.href) {
      last.text += span.text;
    } else {
      out.push({ ...span });
    }
  }
  return out;
}

const HEADING = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const LIST_ITEM = /^(\s*)([-*•+]|\d{1,3}[.)])\s+(.*)$/;
const QUOTE = /^\s*>\s?(.*)$/;
const TABLE_DIVIDER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function tableCells(line: string): Span[][] {
  return line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => parseInline(cell.trim()));
}

export function parseMarkdown(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const blocks: Block[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', spans: parseInline(paragraph.join('\n')) });
    paragraph = [];
  };

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].replace(/\s+$/, '');
    if (!line.trim()) {
      flushParagraph();
      continue;
    }
    const last = paragraph.length ? undefined : blocks[blocks.length - 1];
    let match: RegExpExecArray | null;

    if (line.includes('|') && index + 1 < lines.length && TABLE_DIVIDER.test(lines[index + 1]) && lines[index + 1].includes('-')) {
      flushParagraph();
      const header = tableCells(line);
      const rows: Span[][][] = [];
      index += 2;
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        rows.push(tableCells(lines[index]));
        index += 1;
      }
      index -= 1;
      blocks.push({ type: 'table', header, rows });
    } else if ((match = HEADING.exec(line))) {
      flushParagraph();
      blocks.push({ type: 'heading', level: match[1].length, spans: parseInline(match[2]) });
    } else if (RULE.test(line)) {
      flushParagraph();
      blocks.push({ type: 'rule' });
    } else if ((match = LIST_ITEM.exec(line))) {
      flushParagraph();
      const depth = Math.min(2, Math.floor(match[1].replace(/\t/g, '  ').length / 2));
      const item: ListItem = { spans: parseInline(match[3]), depth, number: /\d/.test(match[2]) ? `${parseInt(match[2], 10)}.` : null };
      if (last?.type === 'list') last.items.push(item);
      else blocks.push({ type: 'list', items: [item] });
    } else if ((match = QUOTE.exec(line))) {
      flushParagraph();
      if (last?.type === 'quote') last.spans = merge([...last.spans, { text: '\n' }, ...parseInline(match[1])]);
      else blocks.push({ type: 'quote', spans: parseInline(match[1]) });
    } else if (last?.type === 'list' && /^\s+/.test(lines[index])) {
      const item = last.items[last.items.length - 1];
      item.spans = merge([...item.spans, { text: ' ' }, ...parseInline(line.trim())]);
    } else {
      paragraph.push(line.trim());
    }
  }
  flushParagraph();
  return blocks;
}

/** Plain text without markdown markers, for copying and accessibility. */
export function markdownToPlainText(text: string): string {
  return parseMarkdown(text)
    .map((block) => {
      const join = (spans: Span[]) => spans.map((span) => span.text).join('');
      switch (block.type) {
        case 'list':
          return block.items.map((item) => `${'  '.repeat(item.depth)}${item.number ?? '•'} ${join(item.spans)}`).join('\n');
        case 'table':
          return [block.header, ...block.rows].map((row) => row.map(join).join(' | ')).join('\n');
        case 'rule':
          return '';
        default:
          return join(block.spans);
      }
    })
    .filter(Boolean)
    .join('\n\n');
}
