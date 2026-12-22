import type { Theme } from '@blocknote/mantine'

// 편집기 색 = Notion 색표 (밝은 화면 / 어두운 화면)
// 컴퓨터가 다크 모드면 어두운 색, 아니면 밝은 색 (Notion의 "시스템 설정 사용"과 같음)
// 색 이름(red, blue...)은 dep-doc 변환기의 COLORS와 같다.

// 'DEP Hangul' = 한글만 맑은 고딕으로 고정 (index.css의 @font-face)
const FONT =
  '"DEP Hangul", ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI Variable Display", "Segoe UI", Helvetica, "Apple Color Emoji", Arial, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif, "Segoe UI Emoji", "Segoe UI Symbol"'

const LIGHT: Theme = {
  colors: {
    editor: { text: '#1F1E1B', background: '#FFFFFF' },
    menu: { text: '#1F1E1B', background: '#FFFFFF' },
    tooltip: { text: '#FFFFFF', background: '#0F0F0F' },
    hovered: { text: '#1F1E1B', background: 'rgba(55, 53, 47, 0.06)' },
    selected: { text: '#FFFFFF', background: '#2383E2' },
    disabled: { text: '#A5A29A', background: '#F1F1EF' },
    shadow: 'rgba(15, 15, 15, 0.1)',
    border: 'rgba(55, 53, 47, 0.09)',
    sideMenu: 'rgba(55, 53, 47, 0.35)',
    highlights: {
      gray: { text: '#787774', background: '#F1F1EF' },
      brown: { text: '#9F6B53', background: '#F4EEEE' },
      orange: { text: '#D9730D', background: '#FBECDD' },
      yellow: { text: '#CB912F', background: '#FBF3DB' },
      green: { text: '#448361', background: '#EDF3EC' },
      blue: { text: '#337EA9', background: '#E7F3F8' },
      purple: { text: '#9065B0', background: '#F6F3F9' },
      pink: { text: '#C14C8A', background: '#FAF1F5' },
      red: { text: '#D44C47', background: '#FDEBEC' },
    },
  },
  borderRadius: 6,
  fontFamily: FONT,
}

const DARK: Theme = {
  colors: {
    editor: { text: '#EDEDED', background: '#191919' },
    menu: { text: '#EDEDED', background: '#252525' },
    tooltip: { text: '#EDEDED', background: '#2F2F2F' },
    hovered: { text: '#EDEDED', background: 'rgba(255, 255, 255, 0.055)' },
    selected: { text: '#FFFFFF', background: '#2383E2' },
    disabled: { text: '#7F7F7F', background: '#2F2F2F' },
    shadow: 'rgba(0, 0, 0, 0.4)',
    border: 'rgba(255, 255, 255, 0.094)',
    sideMenu: 'rgba(255, 255, 255, 0.35)',
    highlights: {
      gray: { text: '#9B9B9B', background: '#2F2F2F' },
      brown: { text: '#BA856F', background: '#4A3228' },
      orange: { text: '#C77D48', background: '#5C3B23' },
      yellow: { text: '#CA9849', background: '#564328' },
      green: { text: '#529E72', background: '#243D30' },
      blue: { text: '#5E87C9', background: '#143A4E' },
      purple: { text: '#9D68D3', background: '#3C2D49' },
      pink: { text: '#D15796', background: '#4E2C3C' },
      red: { text: '#DF5452', background: '#522E2A' },
    },
  },
  borderRadius: 6,
  fontFamily: FONT,
}

export const DEP_THEME = { light: LIGHT, dark: DARK }
