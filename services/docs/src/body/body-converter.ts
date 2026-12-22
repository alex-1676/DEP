import { Injectable } from "@nestjs/common";
import { ServerBlockNoteEditor } from "@blocknote/server-util";
import { getDocument } from "@blocknote/server-util/dom";
import * as Y from "yjs";
import { depSchema } from "./schema.js";
import { parseMarkdown } from "./markdown/parse.js";
import { printBlocks, printBlocksWithRanges } from "./markdown/print.js";
import { updateYFragment } from "y-prosemirror";

// Yjs 문서 안에서 본문이 들어 있는 칸 이름. 프론트 편집기도 같은 이름을 써야 같은 본문을 봄
export const FRAGMENT = "document-store";

export type Block = typeof depSchema.Block;
export type PartialBlock = typeof depSchema.PartialBlock;

// 본문 변환 담당: 마크다운 ⇄ 블록 ⇄ ydoc
@Injectable()
export class BodyConverter {
  // 서버용 BlockNote 편집기. 화면 없이 변환만 함. 만드는 비용이 커서 1개만 만들어 재사용
  private readonly editor = ServerBlockNoteEditor.create({ schema: depSchema }, getDocument());

  // 마크다운 → 블록 (Claude가 쓸 때)
  markdownToBlocks(markdown: string): PartialBlock[] {
    return parseMarkdown(markdown) as PartialBlock[];
  }

  // 블록 → 마크다운 (Claude가 읽을 때)
  blocksToMarkdown(blocks: PartialBlock[]): string {
    return printBlocks(blocks as any);
  }

  // 블록 → ydoc (동시편집용 원본 만들기)
  blocksToYDoc(blocks: PartialBlock[]): Y.Doc {
    return this.editor.blocksToYDoc(blocks, FRAGMENT);
  }

  // ydoc → 블록 (읽기·검색용 사본 만들기)
  yDocToBlocks(ydoc: Y.Doc): Block[] {
    return this.editor.yDocToBlocks(ydoc, FRAGMENT);
  }

  
  // 블록 → 마크다운 + 최상위 블록마다 글자 위치 (AI 수정에서 찾은 글자가 몇 번째 블록인지 알기 위해)
  blocksToMarkdownWithRanges(blocks: PartialBlock[]): { markdown: string; ranges: { start: number; end: number }[] } {
    return printBlocksWithRanges(blocks as any);
  }

  // 블록 목록 → 기존 ydoc에 "차이만" 반영 (AI 수정용)
  // 같은 블록은 그대로, 같은 종류 블록은 바뀐 글자만, 없어진 블록은 삭제, 새 블록만 삽입
  // updateYFragment: 브라우저 편집기가 화면 변경을 Yjs에 반영할 때 쓰는 것과 같은 함수 (y-prosemirror)
  applyBlocks(ydoc: Y.Doc, blocks: PartialBlock[]): void {
    const pmDoc = this.editor._blocksToProsemirrorNode(blocks);
    updateYFragment(ydoc, ydoc.getXmlFragment(FRAGMENT), pmDoc, { mapping: new Map(), isOMark: new Map() });
  }
  

  // 새 페이지 본문 한 번에 만들기: page_body 표에 넣을 두 칸(ydoc, content)을 돌려줌
  markdownToBody(markdown: string): { ydoc: Buffer; content: Block[] } {
    const ydoc = this.blocksToYDoc(this.markdownToBlocks(markdown));
    return {
      ydoc: Buffer.from(Y.encodeStateAsUpdate(ydoc)),
      content: this.yDocToBlocks(ydoc),
    };
  }
}