import { Injectable } from "@nestjs/common";
import * as Y from "yjs";
import { BodyConverter, Block, PartialBlock } from "./body-converter.js";
import { createHash } from "node:crypto";

/**
 * AI 본문 수정: 찾아 바꾸기 / 앞뒤 추가 / 전체 교체.
 * 넘겨받은 Yjs 문서(BodyStore.edit의 작업용 사본)만 고친다. DB·잠금은 모름.
 *
 * 순서: 문서 → 블록 → 마크다운(+최상위 블록별 글자 위치) → 마크다운에서 찾기
 *      → 찾은 곳이 걸친 최상위 블록 구간만 고친 마크다운으로 다시 파싱
 *      → 같은 자리 블록에 옛 id 물려주기 → applyBlocks로 차이만 반영
 */

// 실패 이유. PageService가 HTTP 응답으로 바꿈
export type BodyEditErrorCode = "AMBIGUOUS" | "NOT_FOUND" | "PAGES_WOULD_BE_DELETED" | "CONFLICT";

// 본문 마크다은의 지문 , GET 응답의 hash 만들기와 PUT의 baseHash 비교에 같이 쓴다.
export function markdownHash(markdown: string): string {
    return createHash("sha256").update(markdown).digest("hex");
}

export class BodyEditError extends Error {
  constructor(
    readonly code: BodyEditErrorCode,
    message: string,
    readonly matches: string[] = [], // AMBIGUOUS: 일치한 곳마다 그 줄 (Claude가 보고 더 길게 다시 보냄)
    readonly pageIds: string[] = [], // PAGES_WOULD_BE_DELETED: 지워질 페이지 블록 id
  ) {
    super(message);
  }
}

export type TextUpdate = { oldText: string; newText: string; replaceAll?: boolean };
export type InsertPosition = "start" | "end" | "before" | "after";

// TODO(페이지 블록): 지금은 스키마에 페이지 블록이 없어 감지 결과가 항상 빈 목록 / 추후 page 블록 추가 시 이 이름으로 감지
const PAGE_BLOCK_TYPE = "page";

type Range = { start: number; end: number };
type Tree = { id?: string; type?: string; children?: Tree[] };

@Injectable()
export class BodyEditor {
  constructor(private readonly converter: BodyConverter) {}

  /**
   * 찾아 바꾸기. 항목마다 최신 문서에서 찾음 (앞 항목이 바꾼 결과 위에서)
   *  - 못 찾은 항목: warnings에 넣고 계속
   *  - 여러 곳 일치 + replaceAll 아님: AMBIGUOUS (요청 전체 실패 → ROLLBACK)
   *  - 하나도 못 바꿈: NOT_FOUND
   */
  updateText(doc: Y.Doc, updates: TextUpdate[], allowDeletingPages: boolean): { warnings: string[] } {
    const warnings: string[] = [];
    let applied = 0;

    for (const u of updates) {
      const { blocks, markdown, ranges } = this.read(doc);
      const starts = findAll(markdown, u.oldText);

      if (starts.length === 0) {
        warnings.push(`찾지 못함: "${u.oldText}"`);
        continue;
      }
      if (starts.length > 1 && !u.replaceAll) {
        throw new BodyEditError(
          "AMBIGUOUS",
          `${starts.length}곳에서 일치합니다. 앞뒤 글자를 더 붙여 한 곳만 일치하게 하거나 replaceAll을 쓰세요: "${u.oldText}"`,
          starts.map((s) => lineAround(markdown, s, s + u.oldText.length)),
        );
      }

      // 일치한 곳들이 걸친 최상위 블록 구간 [lo, hi]
      const span = blockSpan(ranges, starts[0], starts[starts.length - 1] + u.oldText.length);
      let lo = span[0];
      const hi = span[1];
      // 번호 목록 중간부터 자르면 "3. 셋"이 3부터 시작하는 새 목록으로 파싱됨 → 그 목록 첫 항목까지 넓힘
      while (lo > 0 && blocks[lo].type === "numberedListItem" && blocks[lo - 1].type === "numberedListItem") lo--;

      const segment = markdown.slice(ranges[lo].start, ranges[hi].end);
      const replaced = segment.split(u.oldText).join(u.newText);
      this.replaceBlocks(doc, blocks, lo, hi, this.converter.markdownToBlocks(replaced), allowDeletingPages);
      applied++;
    }

    if (applied === 0) throw new BodyEditError("NOT_FOUND", warnings.join("\n"));
    return { warnings };
  }

  /** 앞뒤 추가. before/after는 anchor 글자가 들어 있는 최상위 블록의 앞/뒤에 넣음 */
  insert(doc: Y.Doc, markdown: string, position: InsertPosition, anchor?: string): void {
    const { blocks, markdown: current, ranges } = this.read(doc);

    let index: number;
    if (position === "start") index = 0;
    else if (position === "end") index = blocks.length;
    else {
      if (!anchor) throw new BodyEditError("NOT_FOUND", `position이 ${position}이면 anchor가 필요합니다`);
      const starts = findAll(current, anchor);
      if (starts.length === 0) throw new BodyEditError("NOT_FOUND", `찾지 못함: "${anchor}"`);
      if (starts.length > 1) {
        throw new BodyEditError(
          "AMBIGUOUS",
          `${starts.length}곳에서 일치합니다. 앞뒤 글자를 더 붙여 한 곳만 일치하게 하세요: "${anchor}"`,
          starts.map((s) => lineAround(current, s, s + anchor.length)),
        );
      }
      const [lo, hi] = blockSpan(ranges, starts[0], starts[0] + anchor.length);
      index = position === "before" ? lo : hi + 1;
    }

    const added = this.converter.markdownToBlocks(markdown);
    this.converter.applyBlocks(doc, [...blocks.slice(0, index), ...added, ...blocks.slice(index)]);
  }

    /**
   * 전체 교체. 지금 본문 해시가 baseHash(Claude가 GET으로 본 본문)와 다르면 CONFLICT
   * 같은 자리·같은 종류 블록은 옛 id를 물려받아 바뀐 글자만 고쳐짐
   */
  replaceContent(doc: Y.Doc, markdown: string, baseHash: string, allowDeletingPages: boolean): void {
    const { blocks, markdown: current } = this.read(doc);
    if (markdownHash(current) !== baseHash) {
      throw new BodyEditError("CONFLICT", "읽은 뒤에 본문이 바뀌었습니다. 최신 본문을 다시 읽고 교체하세요");
    }
    this.replaceBlocks(doc, blocks, 0, blocks.length - 1, this.converter.markdownToBlocks(markdown), allowDeletingPages);
  }

  // 문서 → 블록 + 마크다운 + 최상위 블록별 글자 위치
  private read(doc: Y.Doc) {
    const blocks = this.converter.yDocToBlocks(doc);
    return { blocks, ...this.converter.blocksToMarkdownWithRanges(blocks) };
  }

  // 최상위 블록 [lo, hi]를 newBlocks로 바꿈: 옛 id 물려주기 → 페이지 블록 삭제 확인 → 차이만 반영
  private replaceBlocks(doc: Y.Doc, blocks: Block[], lo: number, hi: number, newBlocks: PartialBlock[], allowDeletingPages: boolean): void {
    const oldBlocks = blocks.slice(lo, hi + 1);
    const sameText = (a: Tree, b: Tree) =>
      this.converter.blocksToMarkdown([a as PartialBlock]) === this.converter.blocksToMarkdown([b as PartialBlock]);
    inheritIds(oldBlocks as Tree[], newBlocks as Tree[], sameText);

    if (!allowDeletingPages) {
      const kept = new Set(pageIds(newBlocks as Tree[]));
      const gone = pageIds(oldBlocks as Tree[]).filter((id) => !kept.has(id));
      if (gone.length > 0) {
        throw new BodyEditError("PAGES_WOULD_BE_DELETED", `하위 페이지 ${gone.length}개가 지워집니다. 지우려면 allowDeletingPages: true`, [], gone);
      }
    }

    this.converter.applyBlocks(doc, [...blocks.slice(0, lo), ...newBlocks, ...blocks.slice(hi + 1)]);
  }
}

// 글자 구간 [from, to)가 걸친 최상위 블록 번호 [lo, hi]. 블록 사이 빈 줄에 닿으면 그 옆 블록까지 포함
function blockSpan(ranges: Range[], from: number, to: number): [number, number] {
  const a = ranges.findIndex((r) => r.end >= from);
  const b = ranges.findLastIndex((r) => r.start <= to);
  return [Math.min(a, b), Math.max(a, b)];
}

// 새 블록들에 옛 블록 id를 물려줌 → applyBlocks가 같은 블록으로 보고 바뀐 글자만 고침 (id가 다르면 다른 블록으로 봄)
//  1) 앞에서부터, 2) 뒤에서부터 내용이 똑같은 블록끼리 짝 → 3) 남은 가운데는 같은 순서·같은 종류끼리 짝 (= 고친 블록)
function inheritIds(olds: Tree[], news: Tree[], same: (a: Tree, b: Tree) => boolean): void {
  const pair = (o: Tree, n: Tree) => {
    n.id = o.id;
    inheritIds(o.children ?? [], n.children ?? [], same);
  };

  let left = 0;
  while (left < olds.length && left < news.length && same(olds[left], news[left])) {
    pair(olds[left], news[left]);
    left++;
  }
  let right = 0;
  while (
    right < olds.length - left &&
    right < news.length - left &&
    same(olds[olds.length - 1 - right], news[news.length - 1 - right])
  ) {
    pair(olds[olds.length - 1 - right], news[news.length - 1 - right]);
    right++;
  }
  for (let i = left; i < olds.length - right && i < news.length - right; i++) {
    if (olds[i].type === news[i].type) pair(olds[i], news[i]);
  }
}

// 블록들(하위 포함) 안의 페이지 블록 id
function pageIds(blocks: Tree[]): string[] {
  return blocks.flatMap((b) => [
    ...(b.type === PAGE_BLOCK_TYPE && b.id ? [b.id] : []),
    ...pageIds(b.children ?? []),
  ]);
}

// text 안에서 word가 나오는 시작 위치들 (겹치지 않게, 앞에서부터)
function findAll(text: string, word: string): number[] {
  const found: number[] = [];
  if (word === "") return found;
  for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + word.length)) found.push(i);
  return found;
}

// [from, to)가 들어 있는 줄 전체 (AMBIGUOUS 응답에 넣어 Claude가 어느 곳인지 보게)
function lineAround(text: string, from: number, to: number): string {
  const start = text.lastIndexOf("\n", from - 1) + 1;
  const end = text.indexOf("\n", to);
  return text.slice(start, end === -1 ? text.length : end);
}