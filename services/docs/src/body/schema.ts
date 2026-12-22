// ⚠ 이 파일은 dep-doc/src/blocks/schema.ts 와 dep-web/src/blocks/schema.ts 가 "완전히 같아야" 한다.
//   (편집기와 서버가 같은 블록 종류를 알아야 같은 문서를 읽고 쓸 수 있음)
//   dep-doc의 npm test 가 두 파일이 같은지 검사한다. 나중에 공용 패키지로 합칠 예정.
//
// DEP 블록 목록 = BlockNote 기본 블록 + 우리가 만든 블록(콜아웃 ...)

import { BlockNoteSchema, createBlockSpec, defaultBlockSpecs } from "@blocknote/core";

// ----- 콜아웃: Notion의 💡 상자 -----
// 아이콘 + 첫 줄 글(content) + 안에 들어가는 하위 블록(children)을 배경색 상자로 감싼다.
// renderFrame: 상자(틀)를 그림. slot 자리에 BlockNote가 첫 줄과 하위 블록을 넣어 준다.
export const createCallout = createBlockSpec(
  {
    type: "callout",
    propSchema: {
      icon: { default: "💡" },
      backgroundColor: { default: "gray" },
      textColor: { default: "default" },
    },
    content: "inline",
  },
  {
    // 첫 줄 글이 들어갈 자리
    render: () => {
      const dom = document.createElement("div");
      dom.className = "dep-callout-text";
      return { dom, contentDOM: dom };
    },

    // 상자: [아이콘] [첫 줄 + 하위 블록]
    renderFrame: (block, editor) => {
      const dom = document.createElement("div");
      dom.className = "dep-callout";

      const icon = document.createElement("button");
      icon.className = "dep-callout-icon";
      icon.type = "button";
      icon.contentEditable = "false";
      icon.title = "아이콘 바꾸기";

      const slot = document.createElement("div");
      slot.className = "dep-callout-body";

      const paint = (b: typeof block) => {
        icon.textContent = b.props.icon || "💡";
        dom.dataset.background = b.props.backgroundColor;
      };
      paint(block);

      // 아이콘 누르면 바꾸기 (임시: 입력창. 나중에 이모지 고르기 창으로)
      icon.addEventListener("mousedown", (event) => event.preventDefault());
      icon.addEventListener("click", () => {
        const current = editor.getBlock(block.id);
        if (!current) return;
        const next = window.prompt("아이콘(이모지)", String(current.props.icon ?? ""));
        if (next !== null && next.trim() !== "") editor.updateBlock(current, { props: { icon: next.trim() } });
      });

      dom.append(icon, slot);
      return { dom, slot, update: (b) => { paint(b); return true; } };
    },
  },
);

export const depSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...defaultBlockSpecs,
    callout: createCallout(),
  },
});
