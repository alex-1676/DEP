import { ATTR_TAIL, formatAttrs, type BlockLike, type Inline, type Styles, type TableCell, type TableContent } from "./spec.js";

// 블록 → DEP 마크다운 (Claude가 페이지를 읽을 때)
//
// 규칙
// - 블록 하나 = 한 줄 (코드블록·표·토글은 여러 줄)
// - 블록 사이는 빈 줄. 단, 목록끼리는 붙여 씀
// - 하위 블록은 탭 한 칸 들여쓰기

const LIST_TYPES = new Set(["bulletListItem", "numberedListItem", "checkListItem"]);

export function printBlocks(blocks: BlockLike[]): string {
  return printSiblings(blocks).join("\n");
}


// 블록 → DEP 마크다운 + 최상위 블록마다 마크다운 안의 글자 위치 [start, end)
// AI 수정에서 찾은 글자가 몇 번째 블록에 있는지 알아낼 때 씀. markdown은 printBlocks 결과와 똑같음
export function printBlocksWithRanges(blocks: BlockLike[]): { markdown: string; ranges: { start: number; end: number }[] } {
  let markdown = "";
  const ranges: { start: number; end: number }[] = [];
  printSiblingParts(blocks).forEach((part, index) => {
    if (index > 0) markdown += part.gap ? "\n\n" : "\n"; // 블록 사이: 빈 줄 or 줄바꿈만
    const start = markdown.length;
    markdown += part.lines.join("\n");
    ranges.push({ start, end: markdown.length });
  });
  return { markdown, ranges };
}


// 형제 블록들 → 블록마다 { 앞에 빈 줄을 둘지, 그 블록의 줄들 }
// 목록끼리는 붙여 쓰고, 그 외에는 블록 사이에 빈 줄
function printSiblingParts(blocks: BlockLike[]): { gap: boolean; lines: string[] }[] {
  let number = 0; // 번호 목록 번호
  return blocks.map((block, index) => {
    const prev = blocks[index - 1];
    const gap = !!prev && !(LIST_TYPES.has(prev.type) && LIST_TYPES.has(block.type));

    number = block.type === "numberedListItem"
      ? (prev?.type === "numberedListItem" ? number + 1 : (block.props?.start ?? 1))
      : 0;

    return { gap, lines: printBlock(block, number) };
  });
}

// 형제 블록들 → 줄 목록
function printSiblings(blocks: BlockLike[]): string[] {
  return printSiblingParts(blocks).flatMap((part) => (part.gap ? ["", ...part.lines] : part.lines));
}

// 블록 하나 → 줄 목록 (하위 블록 포함)
function printBlock(block: BlockLike, number: number): string[] {
  const props = block.props ?? {};
  const children = block.children?.length ? indent(printSiblings(block.children)) : [];
  const text = () => printInline(Array.isArray(block.content) ? block.content : []);
  const colorAttrs = { color: color(props.textColor), bg: color(props.backgroundColor) };
  const textAttrs = { ...colorAttrs, align: props.textAlignment === "left" ? undefined : props.textAlignment };

  switch (block.type) {
    case "paragraph": {
      const body = text();
      return [line(body === "" ? "<empty-block/>" : guardStart(body), textAttrs), ...children];
    }
    case "heading":
      return [
        line(`${"#".repeat(props.level ?? 1)} ${text()}`, {
          ...textAttrs,
          toggle: props.isToggleable ? "true" : undefined,
        }),
        ...children,
      ];
    case "bulletListItem":
      return [line(`- ${text()}`, textAttrs), ...children];
    case "numberedListItem":
      return [line(`${number}. ${text()}`, textAttrs), ...children];
    case "checkListItem":
      return [line(`- [${props.checked ? "x" : " "}] ${text()}`, textAttrs), ...children];
    case "quote":
      return [line(`> ${text()}`, colorAttrs), ...children];
    case "toggleListItem": {
      const attrs = formatAttrs(textAttrs);
      return [`<details${attrs ? " " + attrs : ""}>`, `<summary>${text()}</summary>`, ...children, "</details>"];
    }
    case "callout": {
      // <callout icon="💡" bg="gray">
      //   첫 줄 글      (비어 있으면 <empty-block/>)
      //   하위 블록...
      // </callout>
      const attrs = formatAttrs({ icon: props.icon, bg: props.backgroundColor ?? "default", color: color(props.textColor) });
      const body = text();
      const first = body === "" ? "<empty-block/>" : guardStart(body);
      const inner = block.children?.length ? ["", ...printSiblings(block.children)] : [];
      return [`<callout ${attrs}>`, ...indent([first, ...inner]), "</callout>"];
    }
    case "codeBlock": {
      const code = typeof block.content === "string" ? block.content : plainText(block.content);
      const longest = Math.max(0, ...(code.match(/`+/g) ?? []).map((run) => run.length));
      const fence = "`".repeat(Math.max(3, longest + 1));
      const language = props.language && props.language !== "text" ? props.language : "";
      return [fence + language, ...code.split("\n"), fence, ...children];
    }
    case "table":
      return [...printTable(block.content as TableContent, color(props.textColor)), ...children];
    case "divider":
      return ["---", ...children];
    case "image":
      return [
        line(`![${escapeBracket(props.caption ?? "")}](${escapeUrl(props.url ?? "")})`, mediaAttrs(props)),
        ...children,
      ];
    case "video":
    case "audio":
    case "file": {
      const attrs = formatAttrs({ src: props.url, ...mediaAttrs(props) });
      return [`<${block.type} ${attrs}>${escapeText(props.caption ?? "")}</${block.type}>`, ...children];
    }
    default:
      // 아직 규격에 없는 블록 (나중에 추가할 커스텀 블록 등)
      return [`<!-- 지원하지 않는 블록: ${block.type} -->`, ...children];
  }
}

function mediaAttrs(props: Record<string, any>) {
  return {
    name: props.name || undefined,
    width: props.previewWidth != null ? String(props.previewWidth) : undefined,
    align: props.textAlignment && props.textAlignment !== "left" ? props.textAlignment : undefined,
    bg: color(props.backgroundColor),
    preview: props.showPreview === false ? "false" : undefined,
  };
}

function printTable(table: TableContent, textColor: string | undefined): string[] {
  const rows = table.rows.map((row) =>
    row.cells.map((cell) => {
      const content = Array.isArray(cell) ? cell : (cell as TableCell).content;
      return printInline(content ?? []).replace(/\|/g, "\\|") || " ";
    }),
  );
  if (rows.length === 0) return [];
  const width = Math.max(...rows.map((r) => r.length));
  const toLine = (cells: string[]) =>
    `| ${Array.from({ length: width }, (_, i) => cells[i] ?? " ").join(" | ")} |`;

  // 마크다운 표는 첫 줄이 항상 머리글 모양 → 머리글이 아닌 표는 {header="false"}로 표시
  // 사람이 끌어서 바꾼 칸 너비도 지킴: widths="auto,auto,153,auto"
  const widths = table.columnWidths?.some((w) => w != null)
    ? Array.from({ length: width }, (_, i) => table.columnWidths?.[i] ?? "auto").join(",")
    : undefined;
  const attrs = formatAttrs({ header: table.headerRows ? undefined : "false", widths, color: textColor });
  const first = toLine(rows[0]) + (attrs ? ` {${attrs}}` : "");
  return [first, toLine(Array(width).fill("---")), ...rows.slice(1).map(toLine)];
}

// 줄 끝에 {속성} 붙이기
function line(body: string, attrs: Record<string, string | undefined>): string {
  // 본문이 원래 {..="..."} 로 끝나면 속성으로 오해하지 않게 { 앞에 \
  if (ATTR_TAIL.test(body)) body = body.replace(/\{(?=[^{]*$)/, "\\{");
  const text = formatAttrs(attrs);
  return text ? `${body} {${text}}` : body;
}

function indent(lines: string[]): string[] {
  return lines.map((l) => (l === "" ? "" : "\t" + l));
}

function color(value: unknown): string | undefined {
  return typeof value === "string" && value !== "default" ? value : undefined;
}

// 문단 첫 글자가 제목·목록·인용 등의 기호로 보이면 \ 를 붙여 그냥 글자로
function guardStart(body: string): string {
  if (/^(#{1,6}(\s|$)|[-+*](\s|$)|>|\||`{3}|~{3}|!\[|(-{3,}|\*{3,}|_{3,})$)/.test(body)) return "\\" + body;
  const numbered = body.match(/^(\d{1,9})([.)])(\s|$)/);
  if (numbered) return numbered[1] + "\\" + body.slice(numbered[1].length);
  return body;
}

// ----- 블록 안의 글자 (굵게·색·링크 ...) -----

// 마크다운 기호로 쓰는 서식 (기호 바로 안쪽에 공백이 오면 안 됨)
type Mark = "span" | "u" | "b" | "i" | "s";
const MARK_ORDER: Mark[] = ["span", "u", "b", "i", "s"]; // 바깥 → 안쪽
const MD_MARKS: Record<string, string> = { b: "**", i: "*", s: "~~" };

export function printInline(content: Inline[]): string {
  let out = "";
  const open: { mark: Mark; key: string }[] = []; // 지금 열려 있는 서식 (바깥 → 안쪽)

  const closeFrom = (index: number) => {
    while (open.length > index) {
      const { mark } = open.pop()!;
      if (mark === "span") out += "</span>";
      else if (mark === "u") out += "</u>";
      else {
        // 닫는 기호 앞의 공백은 기호 뒤로 옮김 (**글자 ** → **글자** )
        const space = out.match(/[ \t]+$/)?.[0] ?? "";
        out = out.slice(0, out.length - space.length) + MD_MARKS[mark] + space;
      }
    }
  };

  for (const item of content) {
    if (item.type === "link") {
      closeFrom(0);
      out += `[${printInline(item.content)}](${escapeUrl(item.href)})`;
      continue;
    }
    if (item.text === "") continue;

    const styles: Styles = { ...item.styles };
    if (/^\s+$/.test(item.text)) { delete styles.bold; delete styles.italic; delete styles.strike; }
    const wanted = wantedMarks(styles);

    // 바뀐 서식이 처음 나오는 자리부터 닫기
    let keep = 0;
    while (keep < open.length && wanted.some((w) => w.mark === open[keep].mark && w.key === open[keep].key)) keep++;
    closeFrom(keep);

    let text = item.text;
    const toOpen = wanted.filter((w) => !open.some((o) => o.mark === w.mark));
    if (toOpen.some((w) => w.mark in MD_MARKS)) {
      // 여는 기호 뒤에 공백이 오지 않게, 앞쪽 공백은 기호 앞에 먼저 씀
      const space = text.match(/^[ \t]+/)?.[0] ?? "";
      out += space;
      text = text.slice(space.length);
    }
    for (const w of toOpen) {
      if (w.mark === "span") out += `<span ${w.key}>`;
      else if (w.mark === "u") out += "<u>";
      else out += MD_MARKS[w.mark];
      open.push(w);
    }

    out += styles.code ? printCode(text) : escapeText(text);
  }
  closeFrom(0);

  // 줄 맨 앞·뒤 공백은 그냥 두면 들여쓰기/잘림으로 사라지므로 &#32; 로
  return out
    .replace(/^[ \t]+/, (s) => s.replace(/ /g, "&#32;").replace(/\t/g, "&#9;"))
    .replace(/[ \t]+$/, (s) => s.replace(/ /g, "&#32;").replace(/\t/g, "&#9;"));
}

function wantedMarks(styles: Styles): { mark: Mark; key: string }[] {
  const span = formatAttrs({ color: color(styles.textColor), bg: color(styles.backgroundColor) });
  const marks: { mark: Mark; key: string }[] = [];
  for (const mark of MARK_ORDER) {
    if (mark === "span" && span) marks.push({ mark, key: span });
    if (mark === "u" && styles.underline) marks.push({ mark, key: "" });
    if (mark === "b" && styles.bold) marks.push({ mark, key: "" });
    if (mark === "i" && styles.italic) marks.push({ mark, key: "" });
    if (mark === "s" && styles.strike) marks.push({ mark, key: "" });
  }
  return marks;
}

// `코드` (안에 ` 가 있으면 `` 코드 `` 처럼 더 긴 따옴표)
function printCode(text: string): string {
  return text
    .split("\n")
    .map((part) => {
      if (part === "") return "";
      const longest = Math.max(0, ...(part.match(/`+/g) ?? []).map((run) => run.length));
      const fence = "`".repeat(longest + 1);
      const pad = longest > 0 || /^ .* $/.test(part) ? " " : "";
      return fence + pad + part + pad + fence;
    })
    .join("<br>");
}

// 글자 안의 마크다운 기호를 \ 로 막기 (그냥 글자로 보이게)
export function escapeText(text: string): string {
  const isWord = (ch: string | undefined) => ch !== undefined && /[\p{L}\p{N}]/u.test(ch);
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (ch === "\\" || ch === "*" || ch === "`" || ch === "[" || ch === "]") out += "\\" + ch;
    else if (ch === "~" && (next === "~" || text[i - 1] === "~")) out += "\\~";
    else if (ch === "_" && !(isWord(text[i - 1]) && isWord(next))) out += "\\_"; // snake_case 는 그대로
    else if (ch === "<" && next !== undefined && /[A-Za-z/!]/.test(next)) out += "\\<";
    else if (ch === "&" && ENTITY_AHEAD.test(text.slice(i))) out += "\\&";
    else if (ch === "\n") out += "<br>";
    else out += ch;
  }
  return out;
}
const ENTITY_AHEAD = /^&(#\d+|#x[0-9a-fA-F]+|[a-z]+);/;

function escapeBracket(text: string): string {
  return text.replace(/[\\\][]/g, (c) => "\\" + c);
}

function escapeUrl(url: string): string {
  return url.replace(/ /g, "%20").replace(/\(/g, "%28").replace(/\)/g, "%29");
}

function plainText(content: unknown): string {
  return Array.isArray(content) ? content.map((c: any) => c.text ?? "").join("") : "";
}
