import {
  BasicTextStyleButton,
  BlockTypeSelect,
  blockTypeSelectItems,
  ColorStyleButton,
  CreateLinkButton,
  FileCaptionButton,
  FileDeleteButton,
  FileDownloadButton,
  FilePreviewButton,
  FileRenameButton,
  FileReplaceButton,
  FormattingToolbar,
  useBlockNoteEditor,
} from '@blocknote/react'

// 글자를 드래그하면 위에 뜨는 서식 툴바 (Notion 순서)
//   [텍스트 ▾] | B  I  U  S  <>  | 🔗 | A ▾
// (이미지·파일 블록을 고르면 파일 버튼들이 대신 나옴. 해당 없으면 알아서 안 보임)

const CalloutIcon = () => <span style={{ fontSize: 15, lineHeight: 1 }}>💡</span>

export function Toolbar() {
  const editor = useBlockNoteEditor()
  // 블록 종류 고르기 목록 = 기본 목록 + 콜아웃
  const items = [
    ...blockTypeSelectItems(editor),
    { name: '콜아웃', type: 'callout', props: { icon: '💡', backgroundColor: 'gray' }, icon: CalloutIcon as never },
  ]

  return (
    <FormattingToolbar>
      <BlockTypeSelect key="blockType" items={items} />

      <FileCaptionButton key="fileCaption" />
      <FileReplaceButton key="fileReplace" />
      <FileRenameButton key="fileRename" />
      <FileDeleteButton key="fileDelete" />
      <FileDownloadButton key="fileDownload" />
      <FilePreviewButton key="filePreview" />

      <BasicTextStyleButton key="bold" basicTextStyle="bold" />
      <BasicTextStyleButton key="italic" basicTextStyle="italic" />
      <BasicTextStyleButton key="underline" basicTextStyle="underline" />
      <BasicTextStyleButton key="strike" basicTextStyle="strike" />
      <BasicTextStyleButton key="code" basicTextStyle="code" />
      <CreateLinkButton key="link" />
      <ColorStyleButton key="color" />
    </FormattingToolbar>
  )
}
