# DEP 아키텍처와 시스템 흐름

2026-12-22 기준 확정 구조. 결정 이유와 기각한 대안은 [decisions.md](decisions.md)에 있다.
(루트의 `DEP_아키텍처.md`는 12/11 문서라 이벤트·색인 부분이 옛 결정이다. 이 문서가 우선한다.)

---

## 1. 한눈에

```mermaid
flowchart TB
  subgraph 입구
    B[브라우저 dep-web] ~~~ S[Slack] ~~~ C[Claude MCP]
  end
  IN[Ingress nginx]
  subgraph 업무 서비스 Nest
    P[people] ~~~ W[work] ~~~ D[notion services/docs] ~~~ NO[notification]
  end
  subgraph 읽기·AI
    I[insight Spring] ~~~ A[ai Python] ~~~ X[extract Python]
  end
  subgraph 모델
    G[LLM 게이트웨이 Spring] ~~~ GPU[123 GPU 서버 vLLM]
  end
  K[Kafka + Debezium CDC]
  F[OpenFGA]
  KC[Keycloak]
  입구 --> IN
  IN --> 업무 서비스
  IN --> A
  IN -->|검색| I
  업무 서비스 -->|DB WAL| K
  K -->|토픽 구독| I
  I -->|튜플 쓰기, ListObjects| F
  I -->|파일 파싱| X
  I -->|임베딩| G
  A -->|검색| I
  A -->|MCP 도구, 사용자 토큰| 업무 서비스
  A -->|채팅 첨부 파싱| X
  A -->|LLM| G
  G --> GPU
```

## 2. 서비스와 역할

| 서비스 | 언어 | 하는 일 | 하지 않는 일 |
|---|---|---|---|
| people | Nest | 사람·조직 원본 | ai·insight·게이트웨이 호출 |
| work | Nest | 이슈(Jira식)·프로젝트 원본 | 위와 같음 |
| notion (`services/docs`) | Nest | 페이지·본문·동시편집 원본, 본문 마크다운 사본(`page_markdown`) 저장 | 위와 같음, OpenFGA 튜플 직접 쓰기 |
| notification | Nest | 알림 전달(Slack·메일), 채널 결정 | (미착수) |
| insight | Spring | ① 권한 반영(CDC로 OpenFGA 튜플) ② 색인(Kafka 소비, 어댑터, 청킹, 임베딩 요청, pgvector) ③ `POST /search` ④ Spring Batch(재구축·전체 재색인·매일 대조) | 원본 쓰기 |
| extract | Python | 상태 없는 HTTP `/parse`(파일을 마크다운으로, 파싱·OCR). DB 없음 | Kafka 소비, 청킹 |
| ai | Python | LangGraph 에이전트 루프(LLM과 도구 왕복), 웹 채팅 SSE, Slack, MCP 창구 | 색인 |
| LLM 게이트웨이 | Spring | GPU 앞 관문. OpenAI 호환, 토큰 한도, 입장 제어(채팅 > 에이전트 > 배치), 서킷 브레이커 | (미착수, 지금은 123 vLLM 직접) |
| Workflow | sdm-wf(기존 플랫폼) | 회의 녹음으로 회의록 글 만들기만 | 색인, 이벤트 처리 |

원칙
- 서비스마다 DB를 따로 둔다. 남의 DB를 직접 읽지 않는다.
- 의존은 한 방향이다. 업무 서비스(Nest)는 ai·insight·게이트웨이·Workflow를 부르지 않는다. 업무 서비스는 자기 DB에 저장만 하고, 변경은 CDC가 Kafka로 내보낸다.
- 화면 API가 곧 AI 도구다. 같은 서비스 메서드를 화면, Claude(MCP), 사내 LLM이 사용자 토큰으로 같이 쓴다.
- 모델 호출은 OpenAI 호환 계약(`/v1/embeddings`, `/v1/chat/completions`)에 의존한다. 지금은 123 vLLM에 직접 붙고, 게이트웨이가 생기면 주소 설정만 바꾼다.

## 3. 공통 기반

| 구성 | 버전 | 로컬 포트 | 쓰임 |
|---|---|---|---|
| PostgreSQL + pgvector | pgvector/pgvector:1.0.0-pg18 (PG 18.7, vector 1.0.0) | 55432 | 서비스별 DB(people_db, work_db, docs_db, notification_db, ai_db, keycloak_db, openfga_db, insight_db). `wal_level=logical`, `max_slot_wal_keep_size=2GB` |
| Keycloak | 26.8.2 | 8180 | 로그인(OIDC). realm `dep`. 설정은 keycloak-config-cli 파일로 관리 |
| OpenFGA | v1.23.1 | 8080(HTTP), 8081(gRPC) | 권한 거울(보기 권한만). 모델 `infra/openfga/model.fga` |
| Kafka | apache/kafka 4.4.0 (KRaft, 1대) | 9094(외부) | CDC 토픽. 복제 수 1, 파티션 3, compact |
| Kafka Connect + Debezium | debezium/connect 3.7.1 | 8083 | docs_db WAL을 토픽으로 |
| Redis | (compose 없음) | 6379 | 동시편집 Pod 간 중계만. 2대 테스트 때만 띄움 |
| 123 GPU 서버 | vLLM | 8000(gemma-4-31B-it), 8001(kure-v1 임베딩) | LLM과 임베딩. kure-v1은 1024차원, max_model_len 8192 |

애플리케이션 포트: dep-web 5173, notion 3000, people 3001, work 3002, insight 8090.

---

## 4. 흐름 1: 페이지 편집과 저장 (notion)

| 단계 | 누가 | 무엇을 |
|---|---|---|
| 1 | 브라우저 | BlockNote 편집기에서 타이핑. Yjs 변경을 WebSocket `/collab`(Hocuspocus)으로 보냄 |
| 2 | notion | 메모리의 Yjs 문서에 반영하고, 같은 페이지를 연 다른 사람에게 중계. Pod가 여러 대면 Redis 확장이 Pod 사이를 중계 |
| 3 | notion | 타이핑이 2초 멈추면(최대 10초) 변경 청크를 `page_body_update`에 INSERT, `page.version` +1 |
| 4 | notion | 청크가 100개 쌓이거나 마지막 사람이 나가면 `SELECT ... FOR UPDATE`로 전체본 `page_body`에 합침 |
| 5 | notion | 마크다운 사본 `page_markdown`을 갱신. 만들기·AI 수정·합치기 때는 같은 트랜잭션, 사람 편집은 60초 간격 |

AI(Claude) 수정은 `POST /pages/:id/body/update`(찾아 바꾸기), `POST /pages/:id/body/insert`, `PUT /pages/:id/body`(baseHash 확인)로 살아 있는 Yjs 문서에 반영한다. 페이지별 advisory lock 안에서 처리하고, 고치기 직전 `page_version` 스냅샷을 남긴다.

## 5. 흐름 2: 변경 전파 (CDC)

| 단계 | 누가 | 무엇을 |
|---|---|---|
| 1 | notion | 자기 DB에 저장만 한다(이벤트 발행 코드 없음) |
| 2 | Debezium | docs_db WAL을 읽어 테이블마다 토픽으로 보냄. 메시지 키는 기본키, 값은 `before`·`after`·`source.lsn` |
| 3 | insight | 필요한 토픽만 구독. 컨슈머 그룹은 용도별로 나눔(`insight-authz`, `insight-index`) |

토픽 (topic.prefix `notion`, publication `dep_cdc`, slot `debezium_docs`)

| 토픽 | 원본 테이블 | 쓰는 곳 |
|---|---|---|
| `notion.public.page` | page (REPLICA IDENTITY FULL) | 권한 반영, 색인(제목·권한·휴지통) |
| `notion.public.page_share` | page_share (FULL) | 권한 반영 |
| `notion.public.page_markdown` | page_markdown | 색인(본문) |
| `notion.public.teamspace_member` | teamspace_member (FULL) | 지금 안 씀(권한 데이터 아님) |
| `notion.public.cdc_heartbeat` | cdc_heartbeat | 슬롯 LSN 전진용(10초마다) |

규칙
- 권한 근거 테이블은 REPLICA IDENTITY FULL로 둔다. 그래야 DELETE·UPDATE 메시지에 옛 행 전체가 들어온다.
- 받는 쪽은 멱등이어야 한다(같은 메시지를 두 번 받아도 결과가 같게). 순서 비교는 `source.lsn`으로 한다.
- 툼스톤(값이 null인 메시지)은 DELETE 뒤 compaction용이라 무시한다.
- 트랜잭션 묶음이나 행동(알림 등)처럼 테이블 변경으로 표현이 안 되는 것이 생기면, 그때만 outbox 테이블 + Debezium Outbox Event Router를 쓴다.

## 6. 흐름 3: 권한 반영 (insight authz, 완료)

| 단계 | 누가 | 무엇을 |
|---|---|---|
| 1 | NotionAuthzListener | `notion.public.page`, `notion.public.page_share` 메시지를 받음(그룹 `insight-authz`) |
| 2 | NotionTupleRules | `before` 행과 `after` 행을 각각 튜플 집합으로 바꿈 |
| 3 | TupleWriter | `after - before`는 Write, `before - after`는 Delete(OpenFGA on_duplicate·on_missing ignore로 멱등) |
| 4 | KafkaErrorConfig | JSON 파싱 오류·OpenFGA 검증 오류는 즉시 DLT(`<토픽>-dlt`), 그 외 예외는 지수 백오프(1초부터 2배, 최대 60초, 무제한) |

변환 규칙
- page 행의 `teamspace_id`가 있으면 `user:* viewer page:{id}` (팀스페이스 페이지는 전원 보기)
- `teamspace_id`가 NULL이면(개인 페이지) `user:{created_by} owner page:{id}`, `parent_id`가 있으면 `page:{parent} parent page:{id}`
- page_share 행은 `user:{user_id} shared_viewer page:{page_id}` (level 무관)

OpenFGA 모델 (`infra/openfga/model.fga`): `page { parent, owner, shared_viewer, granted = owner or shared_viewer or granted from parent, viewer = [user:*] or granted }`. 검색은 `granted`로 ListObjects, 단건 확인은 `viewer`로 Check.

## 7. 흐름 4: 색인 (insight index, 구현 중)

| 단계 | 누가 | 무엇을 |
|---|---|---|
| 1 | 색인 리스너(그룹 `insight-index`) | notion은 `page`(제목·권한·휴지통)와 `page_markdown`(본문) 두 토픽을 받음 |
| 2 | 소스별 어댑터 | 원본 행을 공통 문서 모양(제목, acl_keys, url, hidden, 본문 마크다운)으로 바꿈. 파일이면 extract `/parse`로 마크다운을 받음 |
| 3 | `index_source` upsert | 문서 1건당 1행. `meta_version`(page 토픽 LSN)과 `body_version`(page_markdown 토픽 LSN)을 따로 비교해 옛 메시지는 버림 |
| 4 | 청커(Java) | 마크다운 제목 기준으로 자름. 청크마다 8192토큰 이하 |
| 5 | EmbeddingClient | 바뀐 청크만(`content_hash` SHA-256 비교) `POST /v1/embeddings`로 보냄(32개씩 배치) |
| 6 | Repository | `chunk` 테이블을 문서 단위로 교체 |

규칙
- 제목·권한·휴지통만 바뀌면 재임베딩하지 않고 `index_source`와 `chunk`의 해당 컬럼만 갱신한다. 휴지통은 청크를 지우지 않고 `hidden=true`.
- 본문이 메타보다 먼저 오면 `acl_keys`를 NULL로 둬서 검색에 안 나오게 한다.
- 같은 문서를 두 리스너가 동시에 처리하는 경합은 행 잠금으로 막는다(리스너 단계에서 구현).
- 구조화 데이터(people 등)는 색인하지 않고 AI가 도구로 조회한다.
- work 이슈(예정): 본문은 문서 하나, 댓글은 각각 따로 색인하되 청크 앞에 이슈 제목을 붙여 임베딩, 검색 결과는 `group_key`로 이슈 단위로 묶는다.
- 파일 색인은 글 색인과 별도 리스너로 둔다.

insight_db 테이블 (`services/insight/sql/001_init.sql`)

| 테이블 | 키 | 주요 컬럼 |
|---|---|---|
| `index_source` | (source_type, source_id) | title, acl_keys text[], url, hidden, source_updated_at, meta_version, body_version, deleted |
| `chunk` | id, UNIQUE(source_type, source_id, chunk_index) | source_version, group_key, title, heading, content, content_hash, embedding vector(1024), acl_keys text[], metadata jsonb, url |

인덱스: HNSW(embedding, cosine), GIN(acl_keys), (source_type, source_id), (group_key).
`acl_keys` 값은 `'public'` 또는 OpenFGA 객체 이름(`page:{id}`).

## 8. 흐름 5: 검색 (`POST /search`, 예정)

| 단계 | 누가 | 무엇을 |
|---|---|---|
| 1 | 호출자(ai 또는 브라우저) | 사용자 토큰과 질문을 보냄 |
| 2 | insight | 질문을 자르지 않고 그대로 임베딩(`EmbeddingClient.embed(String)`) |
| 3 | insight | OpenFGA ListObjects(`user:{sub}`, `granted`, `page`)로 볼 수 있는 객체 목록을 받고 `'public'`을 더함 |
| 4 | insight | `WHERE acl_keys && :목록 AND hidden = false`를 건 벡터 검색(사전 필터라 결과 수가 줄지 않음) |
| 5 | insight | 결과(sourceType, sourceId, title, heading, text, score, url, updatedAt)를 반환 |

## 9. 흐름 6: 웹 채팅에서 PDF와 함께 질문 (ai, 예정)

| 단계 | 누가 | 누구에게 | 보내는 것 | 받는 것 |
|---|---|---|---|---|
| 1 | 브라우저 | ai | 질문 + PDF | |
| 2 | ai | extract `/parse` | PDF | 마크다운 |
| 3 | ai | (판단) | | 약 2만 토큰 이하면 프롬프트에 통째로, 넘으면 대화 전용 임시 청크(pgvector에 넣지 않음) |
| 4 | ai | insight `/search` | 질문 + 사용자 토큰 | 권한으로 걸러진 청크 |
| 5 | ai | LLM(게이트웨이 또는 123 vLLM) | 질문 + PDF 내용 + 검색 결과 | 답(또는 도구 호출 요청) |
| 6 | ai | 업무 서비스 API | 도구 호출(사용자 토큰) | 상세 데이터 |
| 7 | ai | 브라우저 | SSE 스트리밍 답 | |

LangGraph 노드 구상(route, retrieve, grade, agent, approve, tools, answer)은 `DEP_아키텍처.md` 5장. 쓰기·삭제·발송 도구는 사람 확인(interrupt) 후 실행.

## 10. 흐름 7: Claude가 MCP로 DEP 사용 (예정)

| 단계 | 누가 | 무엇을 |
|---|---|---|
| 1 | Claude | 사용자 질문을 받고 DEP MCP 도구를 고름. 이 경우 LLM은 Claude이고 ai는 도구만 제공 |
| 2 | ai(MCP 창구) | 검색 도구는 insight `/search`로, 상세 조회·행동 도구는 각 서비스 API로 사용자 토큰을 들고 호출 |
| 3 | 각 서비스 | 자기 권한 규칙으로 확인 후 응답 |

## 11. 흐름 8: 로그인 (완료)

1. dep-web은 Keycloak 리다이렉트 로그인(Authorization Code + PKCE, public client `dep-web`)을 한다. 토큰은 브라우저 메모리에만 둔다(oidc-client-ts InMemoryWebStorage).
2. REST 호출은 `Authorization: Bearer`로 보낸다. notion의 Guard(jose)가 서명·만료·aud(`notion`)를 검사한다.
3. WebSocket(`/collab`)은 연결할 때 토큰을 검사하고, 만료 60초 전에 서버가 새 토큰을 요청한다. 만료 + 10초가 지나면 연결을 끊는다(4401).
4. 처음 로그인한 사용자는 `app_user`(id = Keycloak sub)에 기록한다(JIT).

## 12. 권한 원칙

- 서비스 안 권한(편집 등)은 각 서비스가 자기 DB로 판단한다. 팀원은 OpenFGA를 몰라도 된다.
- OpenFGA는 서비스 DB의 "보기 권한" 거울이다. 튜플은 insight authz만 쓴다. OpenFGA를 읽는 곳은 insight 검색뿐이다.
- notion 보기 규칙: 개인 페이지(teamspace_id NULL)는 작성자 + 공유받은 사람만. 그 외 모든 페이지는 직원 전원.
- notion 편집 규칙: 개인 페이지는 작성자 + editor 공유받은 사람, 팀스페이스 페이지는 전원.
- 권한 단계는 owner / editor / viewer.
- AI 본문 읽기는 MCP로 서비스 API를 거치므로 서비스가 직접 확인한다. OpenFGA 거울이 필요한 곳은 검색 청크다.

## 13. 장애 영향

| 멈춘 곳 | 영향 |
|---|---|
| insight | 검색만 멈춤. 메시지는 Kafka에 남아 재기동 후 이어서 처리 |
| OpenFGA | 튜플 반영은 백오프 재시도, 검색은 거부 |
| 123 GPU / 임베딩 | 색인이 재시도로 대기(타임아웃 연결 3초, 응답 30초 후 백오프). 검색 불가 |
| extract | 파일 색인과 채팅 첨부만 멈춤. 글 색인은 계속 |
| Kafka / Debezium | 원본 서비스는 정상. 슬롯이 WAL을 붙잡음(최대 2GB) |
| Redis | 동시편집은 같은 Pod 안에서 계속. 저장도 계속. 화면에 "실시간 연결 끊김" |
| Keycloak | 새 로그인 불가. 5분 넘으면 편집 연결 끊김 |
