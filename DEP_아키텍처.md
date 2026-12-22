# DEP 아키텍처

2026-12-11 기준. 전체 그림: [DEP 아키텍처 (라이트)](https://claude.ai/artifact/JWFRusFDoNArPCA14n1UBU)

## 1. 한눈에

```mermaid
flowchart TB
  subgraph 입구
    B[브라우저] ~~~ S[Slack] ~~~ C[Claude · MCP]
  end
  N[Ingress nginx<br/>경로 나누기 · HTTPS · WebSocket·SSE 통과]
  subgraph 업무 서비스 Nest
    P[people] ~~~ W[work] ~~~ D[notion] ~~~ NO[notification]
  end
  subgraph AI·읽기
    A[ai<br/>Python · LangGraph] ~~~ X[extract<br/>Python] ~~~ I[insight<br/>Spring]
  end
  subgraph AI 기반
    WF[Workflow<br/>sdm-wf] ~~~ G[LLM 게이트웨이<br/>Spring] ~~~ GPU[GPU<br/>vLLM · 임베딩 · STT]
  end
  F[OpenFGA 권한] ~~~ R[Redis Streams]
  입구 --> N
  N --> 업무 서비스
  N --> A
  N -->|조회| I
  업무 서비스 -->|이벤트 발행| R -->|구독| I
  업무 서비스 -->|권한| F
  I -->|권한| F
  A -->|MCP · 사용자 토큰| 업무 서비스
  A -->|검색| I
  A -->|채팅 파일| X
  I -->|자르기| X
  A -->|회의록 요청| WF
  WF -.->|결과 callback| A
  A -->|LLM| G
  I -->|임베딩| G
  WF --> G
  G --> GPU
```

## 2. 설계 원칙과 이유

| 원칙 | 이유 |
|---|---|
| 서비스마다 DB 분리, 남의 DB는 못 읽음 | 한 서비스의 변경·장애가 다른 서비스 데이터로 번지지 않게 |
| 의존은 한 방향: 업무 서비스는 ai·insight·Workflow·게이트웨이를 부르지 않음 | 순환 의존을 없애 배포·장애를 독립시킴. 업무 서비스는 이벤트만 발행 |
| 쓰기는 원본 서비스에만. insight는 이벤트로만 채움 (CQRS) | 여러 서비스 데이터를 합쳐 읽는 일(검색·대시보드)을 원본 서비스에 부담 주지 않고 한곳에서 |
| 이벤트: outbox → Redis Streams, 계약은 JSON Schema + 버전(`issue.updated.v1`) | 저장과 이벤트 기록을 한 트랜잭션으로. 생산자(Nest)와 소비자(Spring)의 유일한 약속은 형식 |
| 유실 방지는 겹겹이: outbox → Streams 재전달 → 소비자 중복 무시 → 매일 대조 | 한 기술로 100%는 없음. 대조는 이벤트가 아니라 원본 버전 목록과 비교 |
| 동기 호출은 HTTP · MCP. gRPC 기본 안 씀 | 호출 수가 적고 디버깅이 쉬움. 대량 임베딩만 측정 후 검토 |
| 권한 "누가"는 OpenFGA, "언제(상태·기간)"는 서비스 코드. 데이터를 꺼내는 곳에서 확인 | 판단 로직 한곳. 게이트웨이는 모델·기능 권한만. OpenFGA가 멈추면 거부 |
| 화면 API = AI 도구 | 같은 서비스 메서드를 화면·Claude(MCP)·사내 LLM이 같이 씀. 사용자 토큰 그대로 (관리자 토큰 금지) |
| 모델은 전부 LLM 게이트웨이 뒤, OpenAI 호환 | 호출자는 모델 서버를 모름. 모델 교체는 게이트웨이 설정만 |
| 안 쓰는 것: Kafka(기준 넘으면 전환), 서비스 메시, 앞단 API 게이트웨이·BFF | 이 규모(초당 수십 건)에서는 운영 비용만 늘어남 |

## 3. 언어

| 언어 | 서비스 | 이유 |
|---|---|---|
| Nest | people, work, notion, notification | notion은 Hocuspocus·Yjs·BlockNote가 Node 라이브러리. 업무 서비스를 같은 언어로 묶어 이벤트 계약·공통 모듈(JWT, OpenFGA, outbox) 공유 |
| Spring | insight | Spring Batch: 청크 트랜잭션·재시작으로 읽기 모델 재구축, 전체 재색인, 매일 대조 |
| Spring | LLM 게이트웨이 | 토큰 세기(CPU 작업), Spring Cloud Gateway 필터·Resilience4j·Bucket4j 부품 |
| Python | ai, extract | LangGraph, 문서 구조 인식·OCR·토크나이저 라이브러리 |
| TS (기존) | Workflow (sdm-wf) | 이미 있는 플랫폼. DEP 전용 인스턴스, SDM과 공유 안 함 |

## 4. 서비스

### people — 사람과 조직의 기준 정보
- 사람·팀·직급·조직도, 입사·퇴사, 연차·근태, 교육 이력, 하이웍스 연동
- `person.*` 이벤트 → work·notion(이름·팀 사본), notification(퇴사자 알림 중단), insight(팀 집계). people이 멈춰도 다른 화면은 사본으로 정상

### work — 고객과 업무, Jira식
- 고객사·프로젝트·멤버, 장애·이슈(상태 흐름·보드·댓글), 작업계획서, 형상, 일정·WBS·주간보고
- 상태 흐름은 DB 표. 동시 수정은 버전 검사. 이력은 바뀐 칸만 기록(issue_history)
- `issue.*`, `comment.*` → insight, notification

### notion — 문서, Notion식 (구현 중, `services/docs`)
- 페이지 목록·만들기·삭제는 REST, 본문 편집은 WebSocket(`/collab`, Hocuspocus)
- 방 이름: 페이지 방 = `페이지id`, 사이드바 목록 방 = `tree:팀스페이스id`
- 저장: 2~10초마다 변경 조각(`page_body_update`) INSERT → 조각 100개 또는 마지막 사람이 나갈 때 전체본(`page_body`)으로 합치기(`FOR UPDATE`)
- Pod 여러 대: Hocuspocus Redis 확장으로 중계만(라우팅 없음, 락 끔). 끊기면 "실시간 끊김" 신호
- 삭제: 하위 포함 `trashed_at` 기록 → 보던 사람에게 "삭제됨" → 목록 방에 "목록 바뀜"(내용 없이 신호만, 각자 권한으로 다시 조회)
- `page.created/updated/trashed` → insight, notification (예정)
- 기능 정리: [Notion](https://app.notion.com/p/43317c018818818583c5fad54cff72b5)

### notification — 알림 전달
- 요청(종류 + 재료 + 중요도)만 받고 채널은 notification이 결정. 개인 설정, Slack·메일, 반복 알림, 중복 방지·발송 기록

### ai — 대화와 판단 (Python, LangGraph)
- 웹 채팅(SSE), Slack 봇, MCP 도구(사용자 토큰), 아침 브리핑(k8s CronJob, 사용자·날짜별 한 번), 회의록 요청
- 설계는 5장

### extract — 문서 전처리 (Python, DB 없음)
- 파일 → 마크다운(표 구조, 한글 OCR), 글 → 조각(제목·표 단위 + 토큰 수). 자르는 규칙(`max_tokens`, `tokenizer`)은 insight가 넘김
- 호출: insight(본문·첨부 색인), ai(채팅에 올린 파일)
- 분리 이유: 호출자가 둘, CPU·메모리를 많이 씀, 따로 늘림, 깨진 파일로 죽어도 extract만 죽음
- 정할 것: 추출 도구(Python Docling·PaddleOCR vs Java Tika·hwplib)는 실제 문서 20~30개로 시험 후

### insight — 읽기 전용 · 검색 · 색인 (Spring)
- 브라우저 직접 조회(검색·대시보드), AI retrieve(사용자 권한으로 거름). 쓰기 API 없음. Pod: api / batch
- `insight_db` (PostgreSQL + pgvector): 읽기 모델 표, `chunk`, `index_pending`, `index_state`
- 색인 = 청킹(extract) → 임베딩(게이트웨이 → 모델) → `chunk` 저장
  - 이벤트를 받으면 `index_pending`에 문서당 한 줄(2분 뒤 처리, 새 버전이 오면 덮어씀) → 시간이 된 줄을 `FOR UPDATE SKIP LOCKED`로 가져가 처리 → 버전이 그대로일 때만 삭제
  - 조각 해시로 바뀐 조각만 다시 임베딩. 권한 변경은 재임베딩 없이 검색 때 필터
  - 제외: 휴지통·보관·템플릿·아주 짧은 페이지. 사람·상태·일정은 표로만(임베딩 안 함)
- 검색: 질문은 자르지 않고 임베딩만(높은 우선순위) → 벡터 + 키워드(pg_bigm) + 사전 필터 → 재정렬 → 출처와 함께 반환
- Spring Batch: 요청 시(읽기 모델 재구축, 전체 재색인 = v2 표 만들고 교체), 주기(매일 원본 버전 목록과 대조 → 다른 것만 대기열, 일일 집계, DLQ 재시도, 고아 정리)
- 원본에서 언제든 다시 만들 수 있음. 멈추면 검색·대시보드만 축소

### LLM 게이트웨이 (Spring)
- ai·insight·Workflow와 GPU 사이. OpenAI 호환 API, 헤더 `X-Priority`, `X-Source`, `X-On-Behalf-Of`
- Keycloak 토큰 + OpenFGA 모델·기능 권한, 토큰 세기 + Bucket4j 한도, 입장 제어(채팅 > 에이전트 > batch, vLLM /metrics)
- Resilience4j 모델별 서킷 브레이커(5xx·TTFT 초과·스트림 끊김만 실패로 셈), 가벼운 모델로 낮추기(`X-Model-Used`), 호출자는 503 + Retry-After만 처리
- 사용량 기록, 개인정보 가리기
- LiteLLM과 비교: JWT/OIDC가 유료, GPU 상태 기반 입장 제어·OpenFGA 연동 없음 → 직접 만듦. 외부 모델·GPU 여러 대가 생기면 뒤에 LiteLLM 검토

### Workflow (sdm-wf)
- 회의 녹음 → 회의록 글만: ffmpeg 10분 자르기 → STT·화자 구분(batch 레인) → 요약 → 요청에 담긴 콜백 주소(ai)로 결과 전달
- ai가 공간 확인 후 notion 페이지 생성(서비스 토큰 + On-Behalf-Of), notification으로 알림. notion과 Workflow는 서로 모름

### GPU 서버 (RTX PRO 6000 예정)
- vLLM(Gemma 4 후보, 고성능/가벼운), 임베딩·재정렬(KURE-v1, vLLM 또는 TEI), STT(Whisper, vLLM 또는 WhisperX)
- GPU 전까지: 임베딩 TEI CPU + KURE-v1, LLM Ollama 작은 모델 (게이트웨이 설정만 바뀜)

## 5. ai 설계: LangGraph

LangChain 체인은 쓰지 않습니다. 노드는 일반 Python 함수, 모델 호출은 OpenAI 호환 클라이언트로 LLM 게이트웨이를, 도구 호출은 MCP Python SDK를 씁니다.

```mermaid
flowchart LR
  IN[입력<br/>채팅 · Slack · 음성] --> RT{route<br/>가벼운 모델}
  RT -->|일반 대화| AN[answer<br/>고성능 모델]
  RT -->|검색| RE[retrieve<br/>insight 검색]
  RE --> GR{grade<br/>근거 충분?}
  GR -->|부족, 최대 2회| RE
  GR -->|충분| AN
  RT -->|업무 실행| AG[agent<br/>도구 선택]
  AG -->|읽기 도구| TL[tools<br/>MCP 도구]
  AG -->|쓰기·삭제·발송| AP[approve<br/>사람 확인 interrupt]
  AP -->|승인| TL
  TL -->|결과| AG
  AG -->|완료| AN
  AN --> OUT[SSE 스트리밍]
```

| 노드 | 하는 일 | 모델 |
|---|---|---|
| route | 질문 갈래 분류 | 가벼운 |
| retrieve | insight 검색 API. 사용자 권한으로 걸러진 결과만 | 없음 |
| grade | 근거로 답할 수 있는지 판단, 부족하면 질문 고쳐 재검색 | 가벼운 |
| agent | 쓸 도구와 인자 결정 | 고성능 |
| approve | 쓰기·삭제·발송이면 멈추고 승인 대기 | 없음 |
| tools | MCP 도구 실행 (사용자 토큰) | 없음 |
| answer | 근거 인용 답변, 토큰 스트리밍 | 고성능 |

- 체크포인트는 `ai_db`. 승인 대기 중 Pod가 재시작돼도 이어감
- 제한: 재검색 최대 2회, agent ↔ tools 최대 단계 수, 노드별 타임아웃. 게이트웨이가 503이면 검색 결과만 먼저

## 6. 공통 기반

| 구성 | 쓰임 |
|---|---|
| Keycloak | 로그인, OIDC 토큰. 서비스는 서명·만료 검사, sub = 사용자 |
| OpenFGA | 권한 판단. 팀스페이스 → 페이지 → 하위 페이지 상속, 공유, 비공개. 다운 시 거부, 2대 |
| Redis | Streams 이벤트(토픽별 stream + consumer group), 동시편집 Pod 간 중계, 게이트웨이 한도 카운터 |
| PostgreSQL | 서비스별 DB: people_db, work_db, notion_db, notification_db, ai_db, insight_db(pgvector), openfga_db |
| 파일 저장소 | MinIO 또는 NAS. 첨부·녹음 |

## 7. 장애 대비

| 멈춘 곳 | 영향 |
|---|---|
| insight | 검색·대시보드만 축소. 이벤트는 Streams에 남아 복구 후 이어서 처리 |
| extract | 색인이 대기열에 쌓임(유실 없음). 검색은 됨 |
| ai / 게이트웨이 / GPU | AI 기능만 멈춤. 게이트웨이는 서킷 브레이커로 빠르게 503 |
| Redis | 이벤트는 outbox에 쌓였다가 복구 후 전송. 동시편집은 같은 Pod 안에서는 계속, 다른 Pod와는 잠시 끊김 |
| OpenFGA | 권한 확인이 필요한 요청은 거부 |

## 8. 미정

- 추출 도구(Python vs Java), 임베딩 서빙(vLLM vs TEI), STT 서빙(화자 구분 필요 여부), 녹음 보관 기간
- 데이터 민감 등급(일반/민감/기밀)과 Claude로 내보낼 수 있는 범위
- 이슈 설명 서식 변환기를 서버 간에 어떻게 공유할지
