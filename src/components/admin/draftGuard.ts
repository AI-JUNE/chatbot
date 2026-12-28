'use client';
// B17: 답변 설정, 추천 질문, 테스트 질문 화면의 쓰던 글 지키기.
// 세 화면은 메뉴를 옮기면 내려가므로(콘솔의 `{tab === … && <Panel />}`) 쓰던 글이 묻지 않고 사라졌다.
// 화면은 「저장하지 않은 글이 있다」를 콘솔에 알리고, 콘솔은 메뉴 이동·뒤로 가기·창 닫기 때 기존 확인 창(`confirmDiscard`)으로 묻는다.
import { useEffect } from 'react';

/** 화면 이름 — 확인 창의 「대상」 칸에 그대로 보인다. */
export const DRAFT_PANELS = {
  settings: '답변 설정',
  starters: '추천 질문',
  testcases: '테스트 질문',
} as const;
export type DraftPanel = keyof typeof DRAFT_PANELS;

export interface DraftGuardProps {
  /** 저장하지 않은 글이 생기거나 없어질 때 콘솔에 알린다. */
  onDirty?: (panel: DraftPanel, dirty: boolean) => void;
  /** 적던 글을 버릴지 묻는다(콘솔의 `confirmDiscard`). 없으면 묻지 않고 진행한다. */
  confirmDiscard?: (dirty: boolean, what: string) => Promise<boolean>;
}

/** 저장하지 않은 글이 있는지 콘솔에 알리고, 화면이 내려가면 「없음」으로 되돌린다. */
export function useReportDirty(panel: DraftPanel, dirty: boolean, onDirty?: DraftGuardProps['onDirty']): void {
  useEffect(() => {
    onDirty?.(panel, dirty);
  }, [panel, dirty, onDirty]);
  useEffect(() => () => onDirty?.(panel, false), [panel, onDirty]);
}

/** 쓰던 글이 있는 화면 이름들(없으면 빈 글). */
export function dirtyPanelNames(state: Partial<Record<DraftPanel, boolean>>): string {
  return (Object.keys(DRAFT_PANELS) as DraftPanel[]).filter((k) => state[k]).map((k) => DRAFT_PANELS[k]).join(', ');
}
