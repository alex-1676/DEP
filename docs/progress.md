# DEP 진행 상태 (2026-12-22)

새 세션은 이 파일의 "지금 하던 일"부터 이어간다. 작업이 끝날 때마다 이 파일을 갱신한다.

---

## 지금 하던 일: insight 색인 스켈레톤

사용자가 코드를 직접 치고, Claude는 한 단계(파일 하나)씩 안내한다.

| 단계 | 파일 | 상태 |
|---|---|---|
| 1 | `services/insight/sql/001_init.sql` (index_source, chunk) | 완료, insight_db에 적용 |
| 2 | `services/insight/build.gradle.kts` (data-jdbc, restclient, postgresql) | 완료 (24·25줄 openfga-sdk 중복 남음, 사용자가 지울 예정) |
| 3 | `application.yml` (`${ENV}` 자리) | 완료 |
| 4 | `application-local.yml`, `.env`, `.env.example` | 완료, bootRun 확인 |
| 6 | `embedding/EmbeddingProperties.java` (record) | 완료 |
| 7 | `embedding/EmbeddingConfig.java` (RestClient 빈, 타임아웃) | 완료, 컴파일 확인 |
| **8** | **`embedding/EmbeddingClient.java`** (`/v1/embeddings`, 32개 배치, index 정렬) | **코드 안내함, 사용자 작성 대기.** 다음에 컴파일 + 앱을 띄워 실제 벡터 확인 |
| 9 | 마크다운 청커 (Java, 제목 기준, 8192토큰 이하) | 예정 |
| 10 | Repository (Spring Data JDBC `@Query`: index_source upsert·버전 비교, chunk 교체, hidden, acl 갱신) | 예정 |
| 11 | notion 색인 리스너 (`insight-index`, page + page_markdown, 동시 처리 잠금, 4xx DLT 여부 결정) | 예정 |
| 12 | `POST /search` (질문 임베딩, ListObjects, acl 필터 벡터 검색) | 예정 |

그다음: LLM 게이트웨이(Spring), ai(Python, LangGraph), extract(Python). 스켈레톤 시나리오는 "notion 페이지 저장 → 색인 → 채팅 질문 → 검색 → LLM 답".

## 서비스별 상태

### notion (`services/docs`, Nest) — 주요 기능 완료
- 완료: POST/GET 목록/GET 단건(`/pages/:id`, 편집 중이면 메모리 문서, 마크다운 + hash)/DELETE(하위 포함 휴지통), 동시편집(Hocuspocus, 청크 저장·합치기·종료 시 저장), Redis Pod 간 중계, 사이드바 실시간 갱신, DEP 마크다운 변환기, 본문 수정 API 3종(update/insert/PUT), page_version 스냅샷, Keycloak Guard + WebSocket 토큰 갱신, app_user(JIT), page_markdown + 백필 스크립트.
- 테이블 구조: `services/docs/sql/001_init.sql` (12/22 로컬 docs_db에서 뽑음)
- 남은 것: 개인 페이지 화면(목록 필터)과 notion 자체 Check, 권한 요청 화면, Redis 2대 테스트(Redis 죽으면 처음 여는 페이지가 구독 대기로 실패하는 문제), 휴지통 복원(같은 trashed_at 묶음), 페이지 이동(자기 하위 금지), PATCH 제목·아이콘, 본문 page 블록, Redis 끊김 배너(서버 신호는 있음, 화면 미사용), 블록 스키마 공용 패키지, 파일·PDF 업로드, @멘션, 댓글, 내보내기, 데이터베이스(표·보드·캘린더).
- 로컬 DB의 시험 페이지: "[테스트] 본문 수정 API", "[테스트] 마크다운 저장"(휴지통).

### insight (`services/insight`, Spring)
- 권한 반영기 완료(12/21 로컬 확인): 튜플 23개(`user:*` viewer), DLT 토픽 2개, lag 0, page_share c/u/d/툼스톤 처리, 사용자가 INSERT/DELETE 실시간 반영 확인.
- 미확인: 개인 페이지(teamspace NULL)에서 공유 시 Check false에서 true로 바뀌는지(docs_db에 개인 페이지가 아직 없음).
- 사용자 선택 사항: `KafkaErrorConfig` 38줄 로그 문구 "재시도"를 "메시지 처리 실패 {}번째"로.
- 색인은 위 표.

### dep-web (React, Claude 담당)
- Notion풍 트리·하위 페이지·삭제 메뉴·삭제 화면·사이드바 폭/전체 너비, BlockNote 편집기, Keycloak 로그인(oidc-client-ts), authFetch(401 처리), Hocuspocus 토큰.
- 팀스페이스 id는 `dep-web/src/api.ts`의 `TEAMSPACE_ID`에 고정("전체").

### people, work (Nest) — 최소 틀
- person / issue CRUD, `sql/001_init.sql`. 안은 과장님 쪽이 채움.

### infra
- `infra/compose.yaml`: postgres(pgvector), keycloak + keycloak-config, openfga-migrate + openfga, kafka, kafka-connect + kafka-connect-config.
- `infra/postgres/init/01-databases.sql`: 계정·DB·debezium 계정·insight_db vector 확장.
- `infra/debezium/docs-connector.json`, `infra/openfga/model.fga` + `model.test.fga.yaml`(테스트 4/4 통과), `infra/keycloak/realm*/`.

## 나중에 할 것 (운영·포폴)

- lag 알림, DLT redrive, 매일 대조(Workflow schedule 후보), 운영 replicas=3
- 슬롯·소비 지연 모니터링
- 123 배포 방식 결정, 서버 `.env`(운영 비밀번호는 로컬 `imsi00`과 다르게), CI/CD, 이미지 빌드
- 마이그레이션 도구(Flyway) 도입 후 V1 baseline
- Debezium incremental snapshot(커넥터에 테이블 추가 전 들어간 행 처리)
- 부하 테스트: 벡터 검색 필터 recall@k·P95, ListObjects 시간, 본문 수정 이벤트 루프 지연(측정값 500블록 17ms, 2000블록 81ms)
