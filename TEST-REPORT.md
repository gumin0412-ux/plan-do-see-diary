# 6단계 브라우저 검증

node test-stage6.cjs · 독립 임시 SQLite · Chromium · 검증 전용 가상 기록

PASS 37 / FAIL 0 / MANUAL 7

브라우저 오류 및 실행 예외 0건. 상세는 test-results.json 참조. MANUAL은 제출 전 별도 확인이 필요하다.

ID|대상|결과|검사 방법|관찰값|증거
---|---|---|---|---|---
T06-C04|계획 기간|PASS|등록 후 응답과 화면 대조|["2026-12-12","2026-12-18"]|[보기](evidence/plan.png)
T06-C05|계획 우선순위|PASS|등록 후 응답과 화면 대조|["높음"]|[보기](evidence/plan.png)
T06-C06|성공 기준|PASS|등록 후 응답과 화면 대조|["다섯 장 읽기"]|[보기](evidence/plan.png)
T06-C07|계획 예상 분|PASS|등록 후 응답과 화면 대조|[180]|[보기](evidence/plan.png)
T06-C08|수정 전 버전|PASS|두 번 수정 후 최초 값과 직전 값 대조|[[1,"다섯 장 읽기",180],[1,"읽고 요약하기",200]]|[보기](evidence/history.png)
T06-C09|할 일 추가|PASS|추가 후 연결 ID, 응답, 목록 확인|"초안"|[보기](evidence/create.png)
T06-C10|내용 변경|PASS|수정 후 같은 ID의 제목 확인|"첫 장 요약"|[보기](evidence/edit.png)
T06-C11|완료|PASS|완료 클릭 후 완료 행과 버튼 확인|1|[보기](evidence/done.png)
T06-C12|완료 취소|PASS|취소 후 완료 행과 버튼 확인|0|[보기](evidence/undo.png)
T06-C13|삭제|PASS|삭제 후 목록과 삭제 표시 확인|5|[보기](evidence/before-delete.png) [보기](evidence/tasks.png)
T06-C14|마감일|PASS|추가 후 연결 ID, 응답, 목록 확인|"2026-12-13"|[보기](evidence/create.png)
T06-C15|할 일 우선순위|PASS|추가 후 연결 ID, 응답, 목록 확인|"보통"|[보기](evidence/create.png)
T06-C16|태그|PASS|추가 후 연결 ID, 응답, 목록 확인|"정리"|[보기](evidence/create.png)
T06-C17|예상 분|PASS|추가 후 연결 ID, 응답, 목록 확인|10|[보기](evidence/create.png)
T06-C18|검색|PASS|태그 및 제목 검색|["둘째 장","셋째 장"]|[보기](evidence/search.png)
T06-C19|조건 조합|PASS|진행 중과 높음 조합 및 지연 필터|["둘째 장","넷째 장"]|[보기](evidence/filter.png)
T06-C20|정렬과 동점|PASS|마감·우선순위·분 정렬과 동점 등록 순서 (0부터)|[[0,1,2,3,4],[1,3,0,4,2],[0,4,3,2,1]]|[보기](evidence/sort0.png) [보기](evidence/sort1.png) [보기](evidence/sort2.png)
T06-C23|시작 시각|PASS|실행 행과 할 일 연결 및 펼친 내용 확인|"2026-12-13T09:00"|[보기](evidence/runs.png)
T06-C24|종료 시각|PASS|실행 행과 할 일 연결 및 펼친 내용 확인|"2026-12-13T09:35"|[보기](evidence/runs.png)
T06-C25|실제 분|PASS|실행 행과 할 일 연결 및 펼친 내용 확인|35|[보기](evidence/runs.png)
T06-C26|막힘 사유|PASS|실행 행과 할 일 연결 및 펼친 내용 확인|"자료 부족"|[보기](evidence/runs.png)
T06-C27|계획 불변|PASS|실행 전후 계획과 할 일 전체 열 비교|3|[보기](evidence/runs.png) [보기](evidence/export.json)
T06-C21|완료 중복|PASS|더블클릭 후 동일 요청 2개 병렬 재전송|[1,[{"task":1,"finished":"2026-12-15 01:47:33"}]]|[보기](evidence/double.png) [보기](evidence/export.json)
T06-C22|완료 증가량|PASS|더블클릭 전후 완료 수 비교|[0,1]|[보기](evidence/double.png)
T06-C28|유효 할 일|PASS|삭제 1건 제외|5|[보기](evidence/review.png)
T06-C29|현재 완료|PASS|완료 상태 1건|1|[보기](evidence/review.png)
T06-C30|서울 기준 지연|PASS|서울 어제 미완료만 포함, 오늘 및 과거 완료 제외|1|[보기](evidence/review.png)
T06-C31|막힌 할 일|PASS|같은 할 일의 막힘 두 번을 한 번으로 계산|1|[보기](evidence/review.png)
T06-C32|시간 합계와 차이|PASS|빈 계획과 예상 110, 실제 60, 차이 -50 비교|[[0,0,0,0,0,0,0],[110,60,-50]]|[보기](evidence/review.png)
T06-C83|근거 이동|PASS|7개 수치 각각 선택 후 근거 제목 대조|[[0,1,2,3,4],[0],[1],[0],[0,1,2,3,4],[0,1],[0,1,2,3,4]]|[보기](evidence/sources.png)
T06-C33|개선점 이전|PASS|저장한 개선점과 새 계획 출처 비교|"계획 #1에서 반영 · 시작 전에 자료 준비하기"|[보기](evidence/next.png)
T06-C34|서버 DB|PASS|별도 SQLite 연결에서 6개 테이블 전체 대조|[2,2,6,3,1,1]|[보기](evidence/export.json)
T06-C35|새로고침|PASS|새로고침 뒤 전체 행과 계획 화면, 실행 단위 비교|"2026-12-12 ~ 2026-12-18　·　우선순위 높음　·　예상 210분"|[보기](evidence/reload.png)
T06-C78|본인 계획|MANUAL|본인 계획인지 작성자가 확인|본인 계획인지 작성자가 확인|
T06-C79|본인 할 일 5개|MANUAL|본인 계획의 실제 할 일 5개 확인|본인 계획의 실제 할 일 5개 확인|
T06-C80|본인 실행 3건|MANUAL|본인 실행 3건 확인|본인 실행 3건 확인|
T06-C81|본인 회고|MANUAL|본인 기록의 회고 수치 대조|본인 기록의 회고 수치 대조|
T06-C36|전체 JSON|PASS|실제 다운로드 JSON 전체 테이블과 단위 대조|["version","unit","timezone","plans","history","tasks","runs","completions","reviews"]|[보기](evidence/export.json)
T06-C82|공개 안내|PASS|첫 화면 문구 대조|"ⓘ　지금은 로그인이 없어 링크를 아는 사람은 누구나 볼 수 있습니다. 남이 봐도 괜찮은 내용만 넣으세요"|[보기](evidence/welcome.png)
T06-C58|비밀값|MANUAL|전체 이력과 배포 환경은 별도 점검 필요|일부 키 형식 검사 {"files":7,"responses":29,"console":0,"matches":0} · 배포 및 이력 미확인|
T06-C57|문자열 안전 표시|PASS|저장 및 새로고침 후 원문과 DOM, 실행 플래그 확인|"&lt;img src=x onerror=\"window.injected=1\">&lt;script>window.injected=1&lt;/script>"|[보기](evidence/reload.png)
T06-C59|확인 안내|PASS|README 네 항목 및 3단계 확인|["어디로 가나요","무엇을 하나요","무엇이 보이면 통과인가요","안 될 때는 무엇이 보이나요"]|
T06-C60|AI 사용 설명|MANUAL|제출자의 직접 판단과 거절 사유 작성 필요|제출자의 직접 판단과 거절 사유 작성 필요|
T06-C01|공개 URL|MANUAL|공개 주소가 없어 시크릿 창 검증 보류|공개 주소가 없어 시크릿 창 검증 보류|
