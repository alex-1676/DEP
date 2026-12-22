import {
  ALIGNS,
  ATTR_TAIL,
  BLOCK_PROPS,
  COLORS,
  decodeEntity,
  ENTITY,
  parseAttrs,
  type BlockLike,
  type Inline,
  type StyledText,
  type Styles,
  type TableCell,
} from "./spec.js";

// DEP 마크다운 → 블록 (Claude가 페이지를 쓸 때)
//
// 규칙
// - 한 줄 = 블록 하나. 빈 줄은 무시 (빈 블록은 <empty-block/>)
// - 앞 줄보다 더 들여쓴 줄 = 앞 블록의 하위 블록 (탭이든 공백이든)
// - 줄 끝 {color="red" align="center"} = 블록 전체 색·정렬

export function parseMarkdown(markdown: string): BlockLike[] {
  return parseLines(markdown.replace(/\r\n?/g, "\n").split("\n"));
}

const isBlank = (line: string) => line.trim() === "";

// 줄 앞 들여쓰기 너비 (탭 = 4칸)
function indentOf(line: string): number {
  let width = 0;
  for (const ch of line) {
    if (ch === " ") width += 1;
    else if (ch === "\t") width += 4;
    else break;
  }
  return width;
}

// 모든 줄에서 공통 들여쓰기를 빼기 (하위 블록을 다시 맨 앞 기준으로 읽으려고)
function dedent(lines: string[]): string[] {
  const widths = lines.filter((l) => !isBlank(l)).map(indentOf);
  const cut = widths.length ? Math.min(...widths) : 0;
  return lines.map((line) => {
    let width = 0;
    let i = 0;
    while (i < line.length && width < cut && (line[i] === " " || line[i] === "\t")) {
      width += line[i] === "\t" ? 4 : 1;
      i++;
    }
    return line.slice(i);
  });
}

function parseLines(lines: string[]): BlockLike[] {
  const blocks: BlockLike[] = [];
  let i = 0;

  // start부터, base보다 더 들여쓴 줄(사이의 빈 줄 포함)을 모아 하위 블록으로
  const takeChildren = (start: number, base: number): [BlockLike[], number] => {
    let end = start;
    let last = start;
    while (end < lines.length && (isBlank(lines[end]) || indentOf(lines[end]) > base)) {
      if (!isBlank(lines[end])) last = end + 1;
      end++;
    }
    return [last > start ? parseLines(dedent(lines.slice(start, last))) : [], last];
  };

  while (i < lines.length) {
    const raw = lines[i];
    if (isBlank(raw)) { i++; continue; }
    const base = indentOf(raw);
    const text = raw.trim();

    // 주석 <!-- ... --> 은 건너뜀
    if (/^<!--.*-->$/.test(text)) { i++; continue; }

    // 코드블록 ```언어 ... ```
    const fence = text.match(/^(`{3,}|~{3,})\s*([^\s`]*)\s*$/);
    if (fence) {
      const close = new RegExp(`^${fence[1][0] === "`" ? "`" : "~"}{${fence[1].length},}\\s*$`);
      let end = i + 1;
      while (end < lines.length && !close.test(lines[end].trim())) end++;
      const body = dedentBy(lines.slice(i + 1, end), base);
      const [children, next] = takeChildren(Math.min(end + 1, lines.length), base);
      blocks.push(block("codeBlock", { language: fence[2] || "text" }, body.join("\n"), children));
      i = next;
      continue;
    }

    // 토글 <details> <summary>요약</summary> 하위 블록 </details>
    const details = text.match(/^<details(\s[^>]*)?>\s*(.*)$/);
    if (details) {
      let summary = details[2];
      let start = i + 1;
      if (summary === "") {
        while (start < lines.length && isBlank(lines[start])) start++;
        if (start < lines.length && lines[start].trim().startsWith("<summary>")) summary = lines[start++].trim();
      }
      const summaryText = summary.match(/^<summary>(.*?)<\/summary>\s*(?:<\/details>)?$/)?.[1] ?? summary;
      const closedInline = /<\/details>\s*$/.test(summary);

      // 짝이 맞는 </details> 찾기 (안에 토글이 또 있을 수 있음)
      let depth = 1;
      let end = start;
      if (!closedInline) {
        for (; end < lines.length; end++) {
          const t = lines[end].trim();
          if (/^<details(\s[^>]*)?>/.test(t) && !/<\/details>\s*$/.test(t)) depth++;
          else if (t.startsWith("</details>") && --depth === 0) break;
        }
      }
      let children: BlockLike[];
      if (closedInline) { children = []; i = start; }
      else if (end < lines.length) { children = parseLines(dedent(lines.slice(start, end))); i = end + 1; }
      else { [children, i] = takeChildren(start, base); } // 닫는 태그가 없으면 들여쓰기로
      blocks.push(withAttrs(block("toggleListItem", {}, parseInline(summaryText), children), parseAttrs(details[1] ?? "")));
      continue;
    }

    // 콜아웃 <callout icon="💡" bg="gray"> 첫 줄 + 하위 블록 </callout>
    const callout = text.match(/^<callout(\s[^>]*)?>\s*(.*)$/);
    if (callout) {
      const attrs = parseAttrs(callout[1] ?? "");
      let inner: BlockLike[];
      const oneLine = callout[2].match(/^(.*?)<\/callout>\s*$/); // <callout>한 줄</callout>
      if (oneLine) { inner = parseLines([oneLine[1]]); i++; }
      else {
        if (callout[2] !== "") lines[i] = callout[2]; // 여는 태그 뒤에 바로 글이 붙은 경우
        const start = callout[2] !== "" ? i : i + 1;
        let depth = 1;
        let end = start;
        for (; end < lines.length; end++) {
          const t = lines[end].trim();
          if (/^<callout(\s[^>]*)?>/.test(t) && !/<\/callout>\s*$/.test(t)) depth++; // 안에 콜아웃이 또 있음
          else if (t.startsWith("</callout>") && --depth === 0) break;
        }
        if (end < lines.length) { inner = parseLines(dedent(lines.slice(start, end))); i = end + 1; }
        else { [inner, i] = takeChildren(start, base); }
      }
      // 안쪽 첫 블록이 그냥 문단이면 그게 콜아웃의 첫 줄 글, 나머지는 하위 블록
      const head = inner[0];
      const headIsText = head?.type === "paragraph" && !head.children?.length;
      const content = headIsText ? (head.content as Inline[]) : [];
      const children = headIsText ? inner.slice(1) : inner;
      // bg를 안 적으면 Notion처럼 회색 (스키마 기본값)
      blocks.push(withAttrs(block("callout", {}, content, children), attrs));
      continue;
    }

    // 표 | a | b |
    if (text.startsWith("|")) {
      let end = i;
      while (end < lines.length && lines[end].trim().startsWith("|")) end++;
      const tableLines = lines.slice(i, end).map((l) => l.trim());
      const [children, next] = takeChildren(end, base);
      blocks.push({ ...parseTable(tableLines), children });
      i = next;
      continue;
    }

    // 나머지는 한 줄짜리 블록: 줄 끝 {속성}을 떼고 종류를 판단
    const tail = text.match(ATTR_TAIL);
    const attrs = tail ? parseAttrs(tail[1]) : {};
    const body = tail ? text.slice(0, tail.index).trimEnd() : text;
    const [children, next] = takeChildren(i + 1, base);
    i = next;

    blocks.push(withAttrs(lineBlock(body, attrs, blocks[blocks.length - 1], children), attrs));
  }
  return blocks;
}

// 한 줄짜리 블록 판단
function lineBlock(body: string, attrs: Record<string, string>, prev: BlockLike | undefined, children: BlockLike[]): BlockLike {
  let m: RegExpMatchArray | null;

  if (body === "<empty-block/>" || body === "<empty-block>") return block("paragraph", {}, [], children);
  if (/^(-{3,}|\*{3,}|_{3,})$/.test(body)) return block("divider", {}, undefined, children);

  if ((m = body.match(/^(#{1,6})(?:\s+(.*?))?(?:\s+#+)?$/)))
    return block("heading", { level: m[1].length, ...(attrs.toggle === "true" ? { isToggleable: true } : {}) }, parseInline(m[2] ?? ""), children);

  if ((m = body.match(/^[-*+]\s+\[([ xX])\](?:\s+(.*))?$/)))
    return block("checkListItem", { checked: m[1] !== " " }, parseInline(m[2] ?? ""), children);

  if ((m = body.match(/^[-*+](?:\s+(.*))?$/))) return block("bulletListItem", {}, parseInline(m[1] ?? ""), children);

  if ((m = body.match(/^(\d{1,9})[.)](?:\s+(.*))?$/))) {
    const number = Number(m[1]);
    const first = prev?.type !== "numberedListItem";
    return block("numberedListItem", first && number !== 1 ? { start: number } : {}, parseInline(m[2] ?? ""), children);
  }

  if ((m = body.match(/^>\s?(.*)$/))) return block("quote", {}, parseInline(m[1]), children);

  // 이미지 ![캡션](주소)
  if ((m = body.match(/^!\[((?:\\.|[^\]\\])*)\]\(([^)\s]*)\)$/)))
    return block("image", { url: m[2], caption: unescape(m[1]) }, undefined, children);

  // 동영상·소리·파일 <video src="..">캡션</video>
  if ((m = body.match(/^<(video|audio|file)(\s[^>]*?)?\s*(?:\/>|>(.*?)<\/\1>)$/))) {
    const tagAttrs = parseAttrs(m[2] ?? "");
    const media = block(m[1], { url: tagAttrs.src ?? "", caption: unescape(m[3] ?? "") }, undefined, children);
    return withAttrs(media, tagAttrs);
  }

  return block("paragraph", {}, parseInline(body), children);
}

// 속성 이름 → BlockNote props (그 블록 종류에 있는 칸만)
function withAttrs(target: BlockLike, attrs: Record<string, string>): BlockLike {
  const props: Record<string, unknown> = { ...target.props };
  const colorOf = (v: string | undefined) => (v && (COLORS.includes(v) || v === "default") ? v : undefined);

  if (attrs.color?.endsWith("_bg")) props.backgroundColor = colorOf(attrs.color.slice(0, -3));
  else if (colorOf(attrs.color)) props.textColor = attrs.color;
  if (attrs.bg) props.backgroundColor = colorOf(attrs.bg.replace(/_bg$/, ""));
  if (attrs.align && ALIGNS.includes(attrs.align)) props.textAlignment = attrs.align;
  if (attrs.name) props.name = attrs.name;
  if (attrs.icon) props.icon = attrs.icon;
  if (attrs.width && !Number.isNaN(Number(attrs.width))) props.previewWidth = Number(attrs.width);
  if (attrs.preview === "false") props.showPreview = false;

  const allowed = BLOCK_PROPS[target.type] ?? [];
  target.props = Object.fromEntries(Object.entries(props).filter(([k, v]) => v !== undefined && allowed.includes(k)));
  return target;
}

function block(type: string, props: Record<string, unknown>, content: BlockLike["content"], children: BlockLike[]): BlockLike {
  return { type, props, ...(content !== undefined ? { content } : {}), children };
}

// 코드블록 안 줄: 펜스(```)의 들여쓰기만큼만 빼기 (코드 자체의 들여쓰기는 지킴)
function dedentBy(lines: string[], width: number): string[] {
  return lines.map((line) => {
    let w = 0;
    let i = 0;
    while (i < line.length && w < width && (line[i] === " " || line[i] === "\t")) {
      w += line[i] === "\t" ? 4 : 1;
      i++;
    }
    return line.slice(i);
  });
}

// ----- 표 -----

function parseTable(lines: string[]): BlockLike {
  let attrs: Record<string, string> = {};
  const rows: string[][] = [];
  let hasHeader = false;

  lines.forEach((line, index) => {
    if (index === 0) {
      const tail = line.match(ATTR_TAIL);
      if (tail) { attrs = parseAttrs(tail[1]); line = line.slice(0, tail.index).trimEnd(); }
    }
    const cells = splitRow(line);
    if (index === 1 && cells.every((c) => /^:?-+:?$/.test(c.trim()))) { hasHeader = true; return; }
    rows.push(cells);
  });

  const width = Math.max(1, ...rows.map((r) => r.length));
  const content = {
    type: "tableContent" as const,
    ...(hasHeader && attrs.header !== "false" ? { headerRows: 1 } : {}),
    ...(attrs.widths
      ? { columnWidths: Array.from({ length: width }, (_, i) => Number(attrs.widths.split(",")[i]) || undefined) }
      : {}),
    rows: rows.map((cells) => ({
      cells: Array.from({ length: width }, (_, i): TableCell => ({
        type: "tableCell",
        content: parseInline((cells[i] ?? "").trim().replace(/\\\|/g, "|")),
      })),
    })),
  };
  return withAttrs({ type: "table", props: {}, content }, attrs.color ? { color: attrs.color } : {});
}

// | a | b\|c | → ["a", "b\|c"]  (\| 는 칸 나눔이 아님)
function splitRow(line: string): string[] {
  let body = line.trim();
  if (body.startsWith("|")) body = body.slice(1);
  if (body.endsWith("|") && !isEscaped(body, body.length - 1)) body = body.slice(0, -1);
  const cells: string[] = [];
  let current = "";
  for (let i = 0; i < body.length; i++) {
    if (body[i] === "|" && !isEscaped(body, i)) { cells.push(current); current = ""; }
    else current += body[i];
  }
  cells.push(current);
  return cells;
}

function isEscaped(text: string, index: number): boolean {
  let slashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === "\\"; i--) slashes++;
  return slashes % 2 === 1;
}

// ----- 블록 안의 글자 -----

const PUNCT = /[!-/:-@[-`{-~]/; // \ 로 막을 수 있는 기호들
const TAG_STYLES: Record<string, Styles> = {
  u: { underline: true },
  b: { bold: true }, strong: { bold: true },
  i: { italic: true }, em: { italic: true },
  s: { strike: true }, del: { strike: true }, strike: { strike: true },
};

function unescape(text: string): string {
  return text.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

export function parseInline(src: string, base: Styles = {}): Inline[] {
  const out: Inline[] = [];
  const toggles: Styles = {};                         // ** * ~~ 로 켜고 끄는 서식
  const tags: { name: string; styles: Styles }[] = []; // <span> <u> 처럼 열고 닫는 서식
  let buffer = "";

  const current = (): Styles => {
    const styles: Styles = { ...base };
    for (const tag of tags) Object.assign(styles, tag.styles);
    for (const [k, v] of Object.entries(toggles)) if (v) (styles as any)[k] = true;
    return styles;
  };
  const flush = () => {
    if (buffer) pushText(out, buffer, current());
    buffer = "";
  };
  const isSpace = (ch: string | undefined) => ch === undefined || /\s/.test(ch);
  const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);

  // 뒤쪽에 닫는 기호가 있는지 (\ 로 막힌 것·코드 안은 제외하고 대충 확인)
  const hasCloser = (from: number, marker: string) => {
    for (let j = from; j < src.length; j++) {
      if (src[j] === "\\") { j++; continue; }
      if (src.startsWith(marker, j) && !isSpace(src[j - 1])) return true;
    }
    return false;
  };

  // ** * ~~ _ 처리. 성공하면 true
  const toggle = (i: number, marker: string, key: "bold" | "italic" | "strike"): boolean => {
    const before = src[i - 1];
    const after = src[i + marker.length];
    const underscore = marker === "_";
    if (toggles[key]) {
      if (isSpace(before) || (underscore && isWord(after))) return false;
      flush();
      toggles[key] = false;
      return true;
    }
    if (isSpace(after) || (underscore && isWord(before))) return false;
    if (!hasCloser(i + marker.length + 1, marker)) return false;
    flush();
    toggles[key] = true;
    return true;
  };

  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const rest = src.slice(i);
    let m: RegExpMatchArray | null;

    // \* 같은 탈출 문자
    if (ch === "\\" && i + 1 < src.length && PUNCT.test(src[i + 1])) { buffer += src[i + 1]; i += 2; continue; }

    // `코드`
    if (ch === "`") {
      const run = rest.match(/^`+/)![0];
      const close = findCodeClose(src, i + run.length, run.length);
      if (close >= 0) {
        flush();
        let code = src.slice(i + run.length, close);
        if (/^ .* $/.test(code) && code.trim() !== "") code = code.slice(1, -1);
        pushText(out, code, { ...current(), code: true });
        i = close + run.length;
      } else { buffer += run; i += run.length; }
      continue;
    }

    if (ch === "<") {
      if ((m = rest.match(/^<br\s*\/?>/i))) { buffer += "\n"; i += m[0].length; continue; }
      if ((m = rest.match(/^<span(\s[^>]*)?>/))) {
        const a = parseAttrs(m[1] ?? "");
        const styles: Styles = {};
        if (a.color?.endsWith("_bg") && COLORS.includes(a.color.slice(0, -3))) styles.backgroundColor = a.color.slice(0, -3);
        else if (a.color && COLORS.includes(a.color)) styles.textColor = a.color;
        const bg = a.bg?.replace(/_bg$/, "");
        if (bg && COLORS.includes(bg)) styles.backgroundColor = bg;
        if (a.underline === "true") styles.underline = true;
        flush(); tags.push({ name: "span", styles }); i += m[0].length; continue;
      }
      if ((m = rest.match(/^<(u|b|strong|i|em|s|del|strike)>/))) {
        flush(); tags.push({ name: m[1], styles: TAG_STYLES[m[1]] }); i += m[0].length; continue;
      }
      if ((m = rest.match(/^<\/(span|u|b|strong|i|em|s|del|strike)>/))) {
        const at = tags.map((t) => t.name).lastIndexOf(m[1]);
        if (at >= 0) { flush(); tags.splice(at, 1); i += m[0].length; continue; }
      }
    }

    if (ch === "&" && (m = rest.match(ENTITY))) {
      const decoded = decodeEntity(m[1]);
      if (decoded !== undefined) { buffer += decoded; i += m[0].length; continue; }
    }

    // [글자](주소)
    if (ch === "[") {
      const link = matchLink(src, i);
      if (link) {
        flush();
        const inner = parseInline(link.text, current()).flatMap((x) => (x.type === "link" ? x.content : [x]));
        out.push({ type: "link", href: link.href, content: inner as StyledText[] });
        i = link.end;
        continue;
      }
    }

    if (rest.startsWith("~~") && toggle(i, "~~", "strike")) { i += 2; continue; }
    if (rest.startsWith("**") && toggle(i, "**", "bold")) { i += 2; continue; }
    if (rest.startsWith("__") && toggle(i, "__", "bold")) { i += 2; continue; }
    if (ch === "*" && toggle(i, "*", "italic")) { i += 1; continue; }
    if (ch === "_" && toggle(i, "_", "italic")) { i += 1; continue; }

    buffer += ch;
    i++;
  }
  flush();
  return out;
}

// 같은 서식이 이어지면 합치기
function pushText(out: Inline[], text: string, styles: Styles) {
  const clean: Styles = {};
  for (const [k, v] of Object.entries(styles)) if (v !== undefined && v !== false) (clean as any)[k] = v;
  const last = out[out.length - 1];
  if (last?.type === "text" && sameStyles(last.styles, clean)) last.text += text;
  else out.push({ type: "text", text, styles: clean });
}

function sameStyles(a: Styles, b: Styles): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => (a as any)[k] === (b as any)[k]);
}

function findCodeClose(src: string, from: number, length: number): number {
  for (let j = from; j < src.length; j++) {
    if (src[j] !== "`") continue;
    let k = j;
    while (k < src.length && src[k] === "`") k++;
    if (k - j === length) return j;
    j = k - 1;
  }
  return -1;
}

// [글자](주소) 찾기: 대괄호 짝 맞추기 + \ 탈출 고려
function matchLink(src: string, start: number): { text: string; href: string; end: number } | null {
  let depth = 0;
  for (let j = start; j < src.length; j++) {
    if (src[j] === "\\") { j++; continue; }
    if (src[j] === "`") { const c = findCodeClose(src, j + 1, 1); if (c > 0) j = c; continue; }
    if (src[j] === "[") depth++;
    else if (src[j] === "]" && --depth === 0) {
      const m = src.slice(j + 1).match(/^\(([^)\s]*)\)/);
      if (!m) return null;
      return { text: src.slice(start + 1, j), href: decodeURI_(m[1]), end: j + 1 + m[0].length };
    }
  }
  return null;
}

function decodeURI_(url: string): string {
  return url.replace(/%20/g, " ").replace(/%28/g, "(").replace(/%29/g, ")");
}
