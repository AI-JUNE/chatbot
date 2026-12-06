const fs = require('fs');
const add = `
## 2026-12-06 (야간 2회차) DS 6단계 일부: 콘솔 단축키 안내
- admin/page.tsx 상단 머리줄에 「단축키」 단추(aria-expanded, aria-controls)와 안내 영역을 넣음. 「?」 키(Shift+/)로 열고 닫고 Esc 로 닫으며, 입력 중이거나 서랍과 대화상자가 열린 동안에는 듣지 않음. 기존 전역 검색 키 처리기에 합쳐 창 전체 keydown 자리는 늘리지 않음. 안내 내용은 실제 동작하는 키(/ 또는 Ctrl+K, ?, Esc)만 적음. 「[」 키는 사이드바 접기 기능이 없어 넣지 않음.
- tests/shortcut-help.test.mjs 2건 추가(기존 테스트 변경 없음). 테스트 741건 통과, tsc 0건. 화면 검사 최신본(2026-12-05 15:00) 지적 0건. PolyFlow 챗봇 줄은 완료 상태라 새 항목 없음. 브라우저 캡처를 하지 못해 1440, 1024, 390 폭 실측은 미실시(안내 영역은 본문 위 한 줄 블록).
`;
fs.appendFileSync('DESIGN_LOG.md', add, 'utf8');
