// DEP 마크다운 규격에서 print(블록 → 글)와 parse(글 → 블록)가 같이 쓰는 것들
//
// DEP 마크다운 = 표준 마크다운 + 몇 가지 태그 (Notion 마크다운과 최대한 비슷하게)
//   글자 색        <span color="red">글자</span>
//   글자 배경      <span bg="yellow">글자</span>
//   밑줄          <u>글자</u>
//   줄바꿈(블록 안) <br>
//   줄 전체 색·정렬 줄 끝에 {color="red" bg="yellow" align="center"}
//   토글          <details><summary>요약</summary> ... </details>
//   콜아웃        <callout icon="💡" bg="gray"> 첫 줄 + 하위 블록(들여쓰기) </callout>
//   빈 줄 블록     <empty-block/>
//   하위 블록      탭(또는 공백)으로 들여쓰기

// BlockNote가 쓰는 색 이름 (Notion과 같음). "default"는 색 없음.
export const COLORS = ["gray", "brown", "red", "orange", "yellow", "green", "blue", "purple", "pink"];
export const ALIGNS = ["left", "center", "right", "justify"];

// ----- BlockNote 블록 JSON 모양 (필요한 만큼만 직접 적음) -----

export type Styles = {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  code?: boolean;
  textColor?: string;
  backgroundColor?: string;
};

export type StyledText = { type: "text"; text: string; styles: Styles };
export type Link = { type: "link"; href: string; content: StyledText[] };
export type Inline = StyledText | Link;

export type TableCell = { type: "tableCell"; content: Inline[]; props?: Record<string, unknown> };
export type TableContent = {
  type: "tableContent";
  headerRows?: number;
  rows: { cells: (TableCell | Inline[])[] }[];
  columnWidths?: (number | null | undefined)[];
};

export type BlockLike = {
  id?: string;
  type: string;
  props?: Record<string, any>;
  content?: Inline[] | TableContent | string;
  children?: BlockLike[];
};

// 블록 종류마다 받을 수 있는 props (규격 밖의 값이 들어오면 버리려고)
const COLOR_PROPS = ["textColor", "backgroundColor"];
const TEXT_PROPS = [...COLOR_PROPS, "textAlignment"];
const MEDIA_PROPS = ["backgroundColor", "name", "url", "caption", "showPreview"];
export const BLOCK_PROPS: Record<string, string[]> = {
  paragraph: TEXT_PROPS,
  heading: [...TEXT_PROPS, "level", "isToggleable"],
  bulletListItem: TEXT_PROPS,
  numberedListItem: [...TEXT_PROPS, "start"],
  checkListItem: [...TEXT_PROPS, "checked"],
  toggleListItem: TEXT_PROPS,
  quote: COLOR_PROPS,
  codeBlock: ["language"],
  table: ["textColor"],
  divider: [],
  image: [...MEDIA_PROPS, "textAlignment", "previewWidth"],
  video: [...MEDIA_PROPS, "textAlignment", "previewWidth"],
  audio: MEDIA_PROPS,
  file: ["backgroundColor", "name", "url", "caption"],
  callout: ["icon", "backgroundColor", "textColor"],
};

// ----- 속성 {key="value"} / 태그 속성 key="value" -----

// 줄 끝의 {color="red" align="center"} (앞에 \ 가 없을 때만)
export const ATTR_TAIL = /(?<!\\)\{\s*((?:[a-z-]+="[^"]*"\s*)+)\}\s*$/;

export function parseAttrs(text: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const m of text.matchAll(/([a-z-]+)="([^"]*)"/g)) attrs[m[1]] = decodeEntities(m[2]);
  return attrs;
}

export function formatAttrs(attrs: Record<string, string | undefined>): string {
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== "")
    .map(([k, v]) => `${k}="${v!.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`)
    .join(" ");
}

// ----- HTML 엔티티 (&amp; &#32; 등) -----

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
export const ENTITY = /^&(#\d+|#x[0-9a-fA-F]+|[a-z]+);/;

export function decodeEntity(body: string): string | undefined {
  if (body.startsWith("#x")) return String.fromCodePoint(parseInt(body.slice(2), 16));
  if (body.startsWith("#")) return String.fromCodePoint(parseInt(body.slice(1), 10));
  return NAMED[body];
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-z]+);/g, (all, body) => decodeEntity(body) ?? all);
}
