# DEP 설계 결정 기록

사용자가 확정한 결정과 그 이유, 기각한 대안, 대가. 날짜는 2026년.
결정을 바꾸면 이 파일을 고치고, 옛 결정은 지우지 말고 "변경" 표시와 이유를 남긴다.
포트폴리오용 ADR(문제, 선택지, 결정, 대가, 측정)의 원본이다.

---

## 1. 전체 방향

- **목표 (11/26)**: 데이터를 DEP 한곳에 모으고 자연어(웹 채팅·Slack·Claude MCP)로 AI에게 일을 시키는 사내 AI 비서. 참고 사례는 윤자동 "윤비서"(사내 ERP + AI 에이전트). 기능 목록은 그 영상에 나온 기능 전부(견적·매출·세금계산서·증명서 등)를 사내 방식으로 바꿔 포함.
- **AI 구조**: Claude는 MCP로, 사내 LLM(123 서버 gemma-4-31B)은 DEP 안 에이전트(ai)로 같은 도구 목록을 쓴다. "서비스 메서드 = 화면 API + AI 도구" 한 벌. 권한은 사용자 권한 그대로, 중요한 변경은 사람 확인.
- **포트폴리오 기준**: 기능 구현이 아니라 MSA·인프라 설계 고려사항(유실·순서·중복·장애·확장·운영)을 측정과 함께 남긴다. 포폴 핵심 주제 후보: ① 외부 원천 파생 데이터 정합성(CDC, 매일 대조) ② 계층 권한 회수 일관성(OpenFGA 거울) ③ 단일 GPU 앞 요청 스케줄링(게이트웨이).
- **우선순위 (12/16)**: people·work는 과장님 요청으로 최소 틀만(안은 과장님 쪽이 채움). insight·ai·LLM 게이트웨이 워킹 스켈레톤을 먼저. 스켈레톤 = 구조·계약은 최종 모양, 알맹이는 나중에 채움(임시 경로 금지).
- **배포 (12/15)**: DEP 서비스도 123 GPU 서버 한 대에 올린다. 방식(k3s vs compose)은 미정.

## 2. 서비스 구성과 언어 (12/11 확정)

| 결정 | 이유 | 기각한 대안 |
|---|---|---|
| 업무 서비스 4개(people, work, notion, notification)는 Nest | notion은 Hocuspocus·Yjs·BlockNote가 Node 라이브러리. 업무 서비스끼리 공통 모듈(JWT 검사 등) 공유 | 11/18의 Spring 단일 백엔드(dep-backend), 11/22의 Spring + Fastify(dep-doc) 분리 → 폐기 |
| insight는 Spring | Spring Batch(청크 트랜잭션·재시작)로 재구축·전체 재색인·매일 대조, Spring Kafka의 재시도·DLT | Python(FastAPI) insight. 장점은 인정했지만 Kafka 소비·배치·트랜잭션 쪽은 Spring이 성숙 |
| LLM 게이트웨이는 Spring | 토큰 세기(CPU), Resilience4j·Bucket4j 부품 | LiteLLM: JWT/OIDC가 유료, GPU 상태 기반 입장 제어·OpenFGA 연동 없음 |
| ai, extract는 Python | LangGraph, 문서 파싱·OCR·토크나이저 생태계 | |
| Workflow는 기존 sdm-wf | 이미 있는 플랫폼. 회의 녹음으로 회의록 글만 | Workflow로 색인·이벤트 처리: 트리거가 api·schedule·file_watch뿐이고 재시도가 Task별 고정 횟수, 실패 후 수동 retryRun이라 변경 이벤트 처리에 부적합. 매일 대조·전체 재색인 같은 배치에는 적합(후보) |
| 입구는 Kubernetes Ingress(nginx) | 앞단 API 게이트웨이·BFF 없음 | |

근거로 쓰지 않는 것: "회사 스택이라서", "다른 팀 소유라서", "누가 실수할 수 있어서".

## 3. 이벤트 전달: CDC + Kafka (12/16 확정, 앞의 Redis Streams 결정을 대체)

- **결정**: 서비스는 자기 DB에 저장만 한다. Debezium(Kafka Connect)이 WAL을 읽어 테이블마다 토픽으로 보낸다(기본키 compaction). insight가 필요한 토픽만 구독.
- **이유**: outbox 방식은 서비스마다 outbox·버전·발행 코드를 넣어야 해서 여러 개발자가 빠뜨린다. Kafka는 Debezium 기본 경로이고, compaction으로 insight 재구축 때 원본 DB를 건드리지 않으며, 오프셋을 되돌려 재처리할 수 있다.
- **기각**: ① Redis Streams + outbox(12/11~12/12 결정, 유실 대책 WAIT·appendfsync까지 설계했음) ② Redis Streams 먼저 쓰고 나중에 Kafka로 교체: 발행 코드를 만들었다 버리게 됨.
- **대가**: 서버 1대라 복제 수 1. 슬롯이 WAL을 붙잡을 수 있어 `max_slot_wal_keep_size=2GB`. 토픽 간 순서 보장 없음(그래서 insight 사본 테이블에 외래키를 걸지 않고, LSN으로 비교).
- **조건**: ① CDC 계약 목록(insight 등이 읽는 테이블·컬럼) 문서화 ② notion이 본문 마크다운을 별도 테이블(`page_markdown`)에 저장(insight가 Yjs를 못 읽음) ③ 권한 근거 테이블은 REPLICA IDENTITY FULL.
- **토픽 이름**은 보내는 쪽 기준(`notion.public.page`), 받는 쪽 구분은 컨슈머 그룹, 구독은 명시 목록(패턴 구독 안 씀).
- **page_markdown (12/16)**: page 테이블 컬럼이 아니라 별도 테이블(TOAST 값이 CDC 메시지에서 빠지는 문제와 불필요한 메시지 회피). 내용이 바뀔 때만 upsert(`ON CONFLICT ... WHERE hash <>`). 기존 페이지는 `npm run backfill:markdown`.

## 4. 권한: OpenFGA 거울 (12/15~12/17)

- **왜 OpenFGA인가**: AI 비서 때문. insight가 모든 서비스 글의 사본을 검색하므로, 검색 결과마다 원본 권한을 물을 한 곳이 필요하다. OpenFGA 없이 하면 insight가 서비스별 상속 규칙을 복제하거나(A), notion이 페이지마다 볼 수 있는 사람 목록을 펼쳐 저장(B, Glean식)해야 한다. 상속 계산을 직접 짜지 않는 방법은 OpenFGA뿐. 업계 사례: Glean·Microsoft Graph 커넥터(원본마다 권한을 복사해 자기 사본으로 검색).
- **구조 (12/16 사용자 제안 기반 확정)**: 서비스 안 권한은 각 서비스가 자기 DB로. OpenFGA는 "보기 권한"만 옮긴 거울이고, 튜플은 권한 반영기(CDC 소비자)만 쓴다. insight·AI 검색만 OpenFGA를 읽는다. → 이중 쓰기 문제가 없다.
- **반영기 위치 (12/17)**: 독립 서비스 authz-sync 대신 insight 안 `authz` 패키지(그룹 `insight-authz`). 이유: 권한 변경은 드물고, 튜플 규칙과 acl_keys 규칙이 한 코드에 있어 어긋나지 않으며, 배포 단위가 하나 줄어든다. 대가: insight가 죽으면 튜플 반영도 멈춤(Kafka에 남아 따라잡음). 다른 소비자가 OpenFGA를 쓰게 되면 패키지째 분리.
- **노출 방식 (12/15, Notion식)**: 사이드바·검색·AI 답에는 볼 수 있는 페이지만(제목도 정보). 링크로 들어오면 "권한 없음 + 권한 요청" 화면.
- **보기·편집 규칙 (12/16)**: 개인 페이지만 제한, 팀스페이스 페이지는 전원 보기·편집(교육·사례 공유, AI 검색 품질). 편집 대가는 updated_by·page_version·복원으로 막고 나중에 "페이지 잠금". teamspace_member는 권한 데이터가 아님(사이드바용).
- **권한 단계 (12/16)**: owner / editor / viewer. commenter는 댓글 기능이 없어 뺌.
- **공유 데이터 위치**: page_share는 docs_db에 둔다(한때 "공유는 OpenFGA에만"으로 바꿨다가 복귀). 공유 해제 반영 지연 약 1초 감수.
- **민감 데이터 (추천, 미확정)**: 인사평가·연봉 등은 색인하지 않고 MCP로만. 기준은 people 만들 때.
- **어긋남 검사**: 서비스 API와 OpenFGA를 비교하는 매일 대조(예정).
- **집계 질문**: 권한 때문에 빠진 것이 있으면 AI가 말없이 빼지 않고 밝힌다.

## 5. 색인 구조 (12/21 확정)

- **결정**: insight가 Kafka 소비를 전부 맡는다(권한 반영·글 색인·파일 색인). 순서는 소스별 어댑터(마크다운) → 청킹(Java, 마크다운 제목 기준) → 임베딩 요청 → pgvector 저장. extract는 상태 없는 HTTP `/parse`(파일 → 마크다운)만.
- **이유**: Kafka 소비·재시도·DLT·오프셋 관리는 Spring Kafka가 이미 갖춤. 청킹은 마크다운 제목 기준이라 언어 무관. 장애 범위와 작업 성격으로 분리: extract가 죽어도 글 색인은 계속되고, 파싱(무겁고 깨진 파일에 죽을 수 있음)만 격리.
- **기각**: ① extract가 Kafka를 소비하고 청킹·색인까지(12/11 결정) ② insight를 없애고 Python 하나로. 사용자가 "Python에서 하나로 묶는 게 낫지 않나"라고 물었을 때 약한 근거로 추천을 뒤집었다가 취소함. 합쳐도 틀린 구조는 아니지만 위 이유로 분리 유지.
- **"통합 검색창"은 근거가 아님**: 계획에 없는 기능이라 분리 근거에서 뺐다.
- **채팅 첨부 (12/21)**: ai가 extract `/parse` 후 약 2만 토큰 이하면 프롬프트에 통째로, 넘으면 대화 전용 임시 청크(pgvector에 안 넣음).
- **MCP 도구**: 검색은 insight로, 상세 조회·행동은 각 서비스 API로.
- **구조화 데이터**(people 등)는 색인하지 않고 도구로 조회.

## 6. insight_db 설계 (12/21)

- **index_source**: 원본(문서) 1건당 1행, 어댑터가 계산한 공통 값(title, acl_keys, url, hidden)과 마지막 반영 위치. 처음에 notion 전용 사본 테이블(`notion_page_meta`)로 설계했다가 "notion 전용이면 안 된다"는 지적으로 소스 공통 테이블로 재설계. 어댑터(코드)만 소스별.
- **버전은 원본 version 컬럼이 아니라 Debezium `source.lsn`**: 여러 테이블로 만든 문서(이슈 + 댓글)에도 대응하고, 서비스에 version 컬럼을 요구하지 않는다. 메타(page 토픽)와 본문(page_markdown 토픽)은 `meta_version`·`body_version`으로 따로 비교.
- **chunk에 title·acl_keys 복사 유지**: 검색 인덱스(GIN, 필터)를 한 테이블에서 쓰기 위해.
- **content_hash**: SHA-256. 바뀐 청크만 재임베딩.
- **권한 필터**: 청크의 `acl_keys`(`'public'` 또는 `page:{id}`) && 사용자의 ListObjects 결과. 사전 필터 벡터 검색(pgvector iterative scan). 한계가 측정되면 Qdrant(filterable HNSW) 전환 검토. 측정 지표: 필터 적용 recall@k, 선택도별 P95, 사용자별 목록 크기·ListObjects 시간.
- **work 이슈 (12/21, 최종은 work 테이블 보고 확정)**: 본문은 문서 하나, 댓글은 각각 따로 색인하고 청크 앞에 이슈 제목을 붙여 임베딩. 제목이 바뀌면 insight가 chunk.content로 혼자 재임베딩. 검색 결과는 이슈 단위로 묶음(group_key). 댓글을 이슈 하나로 합쳐 색인하면 댓글 하나가 바뀔 때 전체를 다시 임베딩해야 해서 기각.
- **DB 접근**: Spring Data JDBC + `@Query` 네이티브 SQL(JPA 없음). vector·text[]는 문자열로 넘기고 `CAST(:x AS vector)`, `CAST(:x AS text[])`. JdbcClient 직접 호출 대신 `@Query`(사용자 선택).

## 7. insight 구현 세부 (12/17~12/22)

- Spring Boot 4.2.0, Java 25, Gradle Kotlin DSL, spring-kafka, openfga-sdk 0.11.2, Lombok(`@RequiredArgsConstructor`, 리스너부터).
- 패키지: `authz`, `index`, `search`, `embedding`, `common`.
- 에러 처리: JacksonException과 FgaApiValidationError(cause 체인까지)는 즉시 DLT, 그 외 지수 백오프 무제한. DLT 토픽은 `<토픽>-dlt`, NewTopic 빈으로 생성.
- 설정 배치 (12/21, Spring 일반 방식): `application.yml`은 공통 + `${ENV}` 자리(기본값 없음, 운영 누락 시 시작 실패), `spring.profiles.default: local`. `application-local.yml`(git에 올림)이 local 프로필에서 실제 값을 덮어씀. 서버는 `.env`를 compose `env_file`로(k3s면 Secret). 프로젝트에 `.env`(gitignore) + `.env.example`.
- `@ConfigurationProperties` 등록 방식 (12/22): Config 클래스마다 `@EnableConfigurationProperties`(B). `@ConfigurationPropertiesScan`(A)도 검토했지만 사용자가 B 선택. record에 `@Component`는 생성자 바인딩이 안 돼서 불가.
- 임베딩 호출 (12/22): RestClient 빈 하나(연결 3초, 응답 30초 타임아웃, JDK HttpClient). HTTP/JSON 유지(gRPC는 GPU 계산 시간 대비 이득이 수 ms라 기각, 필요하면 `encoding_format: base64`). 32개씩 배치, 응답은 index로 정렬, 개수 불일치는 예외.

## 8. notion(문서) 설계

- **한 서비스**: notion = Nest `services/docs` 하나가 page·본문·동시편집을 모두 가짐.
- **확인 버튼 없음**: 자동 저장, Claude 수정도 바로 반영 + 버전 기록. 확인·승인은 데이터베이스 행 상태(업무 흐름)에서.
- **동시편집 저장 (12/05)**: 변경 청크를 Postgres에(Redis 아님, 잃으면 안 되는 글). 다중 Pod는 라우팅 없이 Hocuspocus Redis 확장으로 중계만, Redis 락 끔(lockTimeout 0). 합치기는 `SELECT ... FOR UPDATE` + DB 원본·청크·메모리 합치기 + `DELETE id <= 읽은 최대 id`. Redis가 죽어도 편집·저장 계속, 화면에 경고 배너.
- **AI 본문 수정 (12/13~12/14)**: Notion MCP 방식. 찾아 바꾸기(기본, 여러 곳 일치 시 실패, 못 찾으면 warnings), 앞·뒤 추가, 전체 교체(PUT, `baseHash` 엄격 확인 후 다르면 409 + 최신 본문). baseVersion은 메모리에만 있는 타이핑을 못 잡아 폐기하고 해시로 바꿈(GitHub Contents sha, HTTP ETag/If-Match 방식). 페이지별 advisory lock(`pg_advisory_xact_lock(hashtextextended(pageId,0))`, lock_timeout). `allowDeletingPages` 기본 false. 3-way merge, diff-match-patch 근사 적용은 거부율 측정 후 ADR 후보.
- **트랜잭션 방식**: 서비스가 `dataSource.transaction`을 열고 repository에 manager를 넘김(@nestjs-cls 안 씀).
- **DEP 마크다운 규격**: 표준 마크다운 + Notion 비슷한 태그(`<span color>`, `<u>`, `<details>`, `<callout>`, 줄 끝 `{color align}`). 변환기 `services/docs/src/body/markdown`.
- **블록 스키마 공용화 (12/14 결정, 미구현)**: npm workspaces 공용 패키지(`packages/blocks`). 지금은 `services/docs/src/body/schema.ts`와 `dep-web/src/blocks/schema.ts`를 손으로 똑같이 유지. 배포 중 버전 섞임 대비: 추가만(expand-contract), 서버 먼저·프론트 나중.
- **라이선스**: 유료 금지. BlockNote xl-*(GPL-3.0)는 사내 직원 전용 조건으로 사용. 계열사·외부 제공 시 재검토.
- **마이그레이션 도구**: 지금은 SQL 파일 + 손 실행. 123 첫 배포 전 결정(추천 Flyway, V1 = 현재 구조 baseline).

## 9. 로그인 (12/15)

- Keycloak 리다이렉트 로그인(Authorization Code + PKCE). ROPC는 안 씀(OAuth 2.1에서 삭제, 하이웍스 브로커링·Slack 계정 연결·OTP 불가).
- 토큰 보관: dep-web은 public client + PKCE, 브라우저 메모리. BFF는 안 씀(구성 요소 추가 없음, 나중에 BFF로 바꿔도 Nest는 그대로). 대가: XSS 대비(CSP, 짧은 토큰). ADR "왜 BFF가 아닌가".
- Keycloak 설정은 keycloak-config-cli 파일(`infra/keycloak/realm/dep.yaml`, 로컬 테스트 사용자 `realm-local/dep-test-users.yaml`). 화면에서 바꾼 것은 파일에 옮겨야 함. refresh token rotation 켬.
- dep-web: oidc-client-ts + react-oidc-context. Nest 토큰 검사: jose + 직접 만든 Guard(Hocuspocus onAuthenticate와 같은 검사 함수 공유. Nest 흔한 방식은 passport라는 것도 인지).
- WebSocket 토큰 만료: 연결 유지 + 토큰 갱신(만료 60초 전 requestToken). 대가: Keycloak이 5분 넘게 죽으면 편집 연결 끊김.
- 로그인 화면 테마(Keycloakify)는 나중.

## 10. work (Jira식 이슈, 11/24 결정, 서버는 12/11 Nest로 변경)

- 화면은 Jira 디자인(Atlaskit), 문서 영역은 Notion 디자인 유지.
- 긴 글도 Yjs 없이 컬럼 저장 + 버전 검사(`UPDATE ... WHERE version = 본 버전`). 이력은 바뀐 컬럼만(issue_history).
- 상태 흐름은 상태 머신 라이브러리 없이 `workflow_transition` 테이블(from, to, 이름, 조건).
- API 모양은 과장님 dep-frontend-v2 mock(`/api/v1`, `{data}` 봉투)에 맞춤.

## 11. LLM 게이트웨이 (12/11 설계, 미착수)

- OpenAI 호환, 헤더 `X-Priority`, `X-Source`, `X-On-Behalf-Of`. Keycloak 토큰 + OpenFGA 모델·기능 권한, 토큰 세기 + Bucket4j 한도, 입장 제어(채팅 > 에이전트 > 배치, vLLM /metrics), Resilience4j 모델별 서킷 브레이커(5xx·TTFT 초과·스트림 끊김만 실패), 가벼운 모델로 낮추기, 사용량 기록, 개인정보 가리기.
- 구현 후보: Spring MVC + RestClient(추천, 미확정).

## 12. 미정

- 123 배포 방식(k3s vs compose), 서버 `.env` 생성
- 마이그레이션 도구(Flyway 추천)
- 추출 도구(Docling·PaddleOCR 등)는 실제 문서 20~30개로 시험 후
- ai에서 insight로 사용자 토큰 전달 방식(Keycloak 단계)
- MCP로 외부(Claude)에 나가는 데이터 범위(사내 LLM 원칙과 충돌 가능, 과장님 결정)
- 4xx 임베딩 오류를 DLT로 보낼지(색인 리스너 단계)
- 사이드바 목록 필터(ListObjects vs 다른 방식), 회사 관리자 규칙
- 계정 연결 표(Keycloak sub, Slack id, 하이웍스 id)는 people에 두는 방향(미확정)
