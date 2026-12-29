// B17: 답변 설정, 추천 질문, 테스트 질문 화면이 저장 응답의 `saved`(서버 보관 결과)를 읽어 알리는 문장.
// 답변 지식 화면(`app/admin/page.tsx` 의 savedWarning)과 같은 뜻이다 — 보관에 실패하면 「저장했습니다」만 보이지 않게 한다.

export interface SavedReply {
  persisted?: boolean;
  reason?: string;
}

const WHY: Record<string, string> = {
  disabled: '서버 보관이 꺼져 있습니다.',
  awaiting_approval: '서버 보관 승인 전입니다.',
  readonly: '서버 저장 공간이 읽기 전용입니다.',
  error: '서버 저장 공간에 쓰지 못했습니다.',
};

/** 보관되지 않았으면 그 사실과 할 일, 보관됐거나 옛 응답(칸 없음)이면 null. */
export function unsavedNote(saved: unknown): string | null {
  if (!saved || typeof saved !== 'object') return null;
  const s = saved as SavedReply;
  if (s.persisted !== false) return null;
  const why = (s.reason && WHY[s.reason]) || '';
  return `화면에는 반영했지만 서버에 보관되지 않았습니다.${why ? ` ${why}` : ''} 서버가 다시 켜지면 사라질 수 있으니 저장소 상태를 확인해 주세요.`;
}
