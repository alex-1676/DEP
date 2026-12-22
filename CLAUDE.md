# DEP — Claude 작업 안내 (2026-12-22 기준)

새 세션은 이 파일을 먼저 따른다. 새 컴퓨터에서는 Claude 메모리가 비어 있으므로 **이 파일과 `docs/`가 규칙·결정·진행의 원본**이다.
결정이나 진행이 바뀌면 메모리만이 아니라 `docs/`의 해당 파일도 고친다.

| 문서 | 내용 | 언제 읽나 |
|---|---|---|
| [docs/progress.md](docs/progress.md) | **지금 하던 일**, 서비스별 상태, 남은 일 | 세션 시작 시 항상 |
| [docs/architecture.md](docs/architecture.md) | 서비스 역할, 시스템 흐름(편집·CDC·권한·색인·검색·채팅·MCP·로그인), 장애 영향 | 설계·코드 작업 전 |
| [docs/decisions.md](docs/decisions.md) | 확정 결정, 이유, 기각한 대안, 대가, 미정 목록 | 설계 질문·기술 선택 전 |
| [docs/working-rules.md](docs/working-rules.md) | 작업·답변 규칙 상세와 그 이유 | 처음 한 번, 헷갈릴 때 |
| [docs/setup.md](docs/setup.md) | 새 컴퓨터 로컬 환경 만들기, 미리 받을 것 | 환경 만들 때 |

## 1. 프로젝트
- DEP(Dawon Engineering Platform): 다원컴퓨팅 사내 업무 플랫폼 + AI 비서(직원 약 80명). 데이터를 한곳에 모으고 웹 채팅·Slack·Claude(MCP)로 AI에게 일을 시킨다.
- 동시에 사용자의 이직 포트폴리오. 기능만이 아니라 **MSA·인프라 설계 고려사항을 ADR(문제→선택지→결정→대가→측정)로** 남기는 것이 목적.
- 사용자: 1년차 백엔드, Java가 더 익숙, Nest/TS와 AI 개념(청킹·임베딩·RAG)은 배우는 중.
- 사람: 정상민 과장(계획서 작성, Workflow(sdm-wf) 구현자, people·work 안을 채움), 사용자(설계·개발).

## 2. 역할 분담
- **Nest와 Spring(insight) 코드는 사용자가 직접 친다.** Claude는 개념 설명 + 파일·정확한 위치 + 그 파일의 전체 코드를 한 단계(파일 하나)씩 준다. 사용자가 "다음"이라고 하면 다음 단계(먼저 사용자가 쓴 파일을 읽고 컴파일 확인).
- Claude가 직접 고치는 것은 사용자가 "너가 해"라고 할 때만. 그때 **주석은 건드리지 않는다**.
- **dep-web(React)은 Claude 담당.**

## 3. 작업 규칙 (요약, 상세와 이유는 docs/working-rules.md)
0. **[최우선] 최종 모양 그대로.** 의존하는 기능을 먼저 만든다. 임시 경로가 필요하면 코드 전에 묻는다. 나중에 바뀔 부분은 미리 말하고 `// TODO(기능명): 지금 ~ / 추후 ~`.
1. **[최우선] 대기업 기준.** 설계 제안 전에 "대형 서비스는 실제로 어떻게 하나"를 먼저 제시. 유실·순서·중복·장애·확장·운영 깊이. "규모가 작으니 생략" 금지, 규모 이야기 자체를 꺼내지 않는다.
2. **맞장구 금지.** "A가 낫지 않나?"에는 맞다 / 장점은 있지만 B가 낫다(이유·업계) / 틀렸다 B가 맞다 중 하나. 추천은 새 근거가 있을 때만 바꾸고 "앞의 ~를 바꿉니다"라고 명시.
3. 답은 한국어, 첫 줄에 직답, 묻지 않은 확장 금지. 비유 금지, 전공용어 + 실제 데이터 예시. 라이브러리 동작은 단순화 의사코드 + 표 + 실제 시험 결과("자세히"면 클래스명까지).
4. **흐름 표기 `A → B: x → y` 금지.** 흐름은 번호 매긴 문장이나 표(단계 | 누가 | 누구에게 | 보내는 것 | 받는 것).
5. 기술 선택은 선택지 표 → 추천 → 사용자가 고름. 데이터 모양(DTO·엔티티·테이블 컬럼)은 처음부터 완성본.
6. service ↔ repository는 흐름 순서대로 짝지어 진행. 긴 쿼리는 Repository에서 SQL 직접(`CAST(x AS type)`).
7. 코드 안내에는 항상 파일과 위치(줄·기준 줄).
8. notion만 기준으로 생각하지 않는다(work, 파일, Slack 등 다른 소스도).
9. 환경변수는 터미널 export·명령 인자 방식으로 안내하지 않는다. 파일(`.env`, `application-local.yml`)이나 배포 설정으로만.
10. 근거로 쓰지 말 것: "회사 스택이라서", "다른 팀 소유라서", "누가 실수할 수 있어서".
11. Notion 문서: 표는 전체 너비(`fit-page-width="true"`), 요청 속 질문은 문서에 넣지 말고 채팅으로, 팀 공유 문서에 학습·포폴·이직 문구 금지.

## 4. 안전 규칙
- 206 서버와 123 GPU 서버: 읽기는 바로, **쓰기는 매번 명령을 보여 주고 허락**. 로컬 DB에 시험 데이터 넣기도 허락 후. 접속 비밀번호는 저장소에 적지 않는다(사용자에게 묻는다).
- 공유 폴더(\\DawonLab)와 sdm-wf는 읽기만. 유료 라이브러리 금지.
- `.env`는 git에 올리지 않는다(`.env.example`만). git push는 사용자가 한다.
- 사용자 개인정보(이메일 등)를 외부 요청에 넣지 않는다.
- 사용자가 띄운 프로세스는 끄지 않는다. Claude가 띄운 것만 pid·task id로 끈다.

## 5. 아키텍처 요약 (확정, 상세는 docs/architecture.md)
| 서비스 | 언어 | 역할 | 상태 |
|---|---|---|---|
| people, work, notion, notification | Nest | 원본 데이터. 자기 DB에 저장만. ai·insight·게이트웨이·Workflow를 부르지 않음 | notion 주요 기능 완료, people·work 최소 틀 |
| insight | Spring | 권한 반영(CDC로 OpenFGA 튜플), 색인(Kafka 소비 → 어댑터 → 청킹 → 임베딩 요청 → pgvector), `POST /search`, Spring Batch(재구축·재색인·매일 대조) | 권한 반영 완료, 색인 구현 중 |
| LLM 게이트웨이 | Spring | GPU 앞 관문, OpenAI 호환, 토큰 한도·입장 제어·서킷 브레이커 | 미착수(지금은 123 vLLM 직접) |
| ai | Python | LangGraph 에이전트 루프, 채팅 SSE, Slack, MCP 창구(사용자 토큰) | 미착수 |
| extract | Python | 파일→마크다운(파싱·OCR) HTTP `/parse`. DB 없음, Kafka 소비 안 함. insight·ai가 호출 | 미착수 |
| Workflow | sdm-wf(기존) | 회의 녹음 → 회의록 글만. 색인 안 함 | 기존 |
- 변경 전파: 서비스 DB → Debezium(CDC) → Kafka 토픽(`notion.public.page` 등) → insight. 이벤트 발행 코드·outbox 없음.
- 권한: 서비스 안 권한은 각 서비스 DB, OpenFGA는 "보기 권한" 거울(튜플은 insight authz만 씀, 읽는 곳은 insight 검색).
- 공통: Keycloak(로그인), OpenFGA, Kafka + Debezium, Redis(동시편집 중계만), PostgreSQL 18 + pgvector(서비스별 DB).

## 6. 서버

### 123 GPU 서버 (36층, 192.168.3.123) — 사내망 전용
| 항목 | 값 (12/15 확인) |
|---|---|
| OS | RHEL 8.10, 컨테이너는 podman |
| CPU / RAM | AMD EPYC 9255 24코어 ×2 (96스레드) / 250GB (사용 가능 약 230GB) |
| 디스크 | sda RAID 894GB(`/`, 559GB 남음), sdb RAID 3.5TB(`/datastorage`, 3.2TB 남음, 모델 파일 `/datastorage/models`) |
| GPU | NVIDIA RTX PRO 6000 Blackwell 96GB ×2 |
| GPU0 (약 90GB 사용) | vLLM `gemma-4-31B-it` :8000 (max-model-len 65536, tool choice) |
| GPU1 | vLLM `kure-v1` 임베딩 :8001 (1024차원, max_model_len 8192, OpenAI 호환 `/v1/embeddings`), `/opt/dep-voice` :8003(음성 추정) |
| 기타 | open-webui, dcgm-exporter :9400, :3030 python3, libvirt VM `sno`(꺼짐) |
| 계정 | root (비밀번호는 사용자에게 물음) |
- 12/15 사용자 결정: DEP 서비스도 이 서버에 올린다(서버 한 대). 배포 방식(k3s vs compose)은 미정.
- 사내망 밖에서는 접속 불가. 임베딩·LLM이 필요한 시험은 사내망에서만(대안은 docs/setup.md 끝).

### 206 서버 (192.168.101.206, smaster, Rocky Linux 9.8)
- PostgreSQL 16(5432)은 SDM·Workflow용이라 건드리지 않는다. admin은 sudo 없이 docker 사용 가능. 계정 비밀번호는 사용자에게 묻는다.

## 7. 코드 지도
| 경로 | 내용 |
|---|---|
| `services/docs` | notion 서비스 (Nest + TypeORM + Hocuspocus + BlockNote). page/, body/(본문 저장·마크다운 변환·AI 수정), collab/(동시편집·Redis 중계·토큰), auth/, user/, teamspace/, `sql/001_init.sql` |
| `services/insight` | Spring Boot 4.2 + Java 25. authz/(권한 반영), embedding/, common/(Kafka 에러·OpenFGA), `sql/001_init.sql` |
| `services/people`, `services/work` | 최소 틀 (person / issue CRUD, 3001 / 3002) |
| `dep-web` | 화면 (React + BlockNote + Mantine + oidc-client-ts). /api, /collab을 3000번으로 프록시 |
| `infra` | compose(postgres·keycloak·openfga·kafka·debezium), postgres init, debezium 커넥터, openfga 모델, keycloak realm |
| `/home/parkhoyoung/work/sdm/sdm-wf` | Workflow 원본 (읽기만, 이 저장소에 없음) |
- 블록 스키마는 `services/docs/src/body/schema.ts`와 `dep-web/src/blocks/schema.ts`가 같아야 한다.
- 로컬 포트: postgres 55432, keycloak 8180, openfga 8080/8081, kafka 9094, connect 8083, notion 3000, people 3001, work 3002, insight 8090, dep-web 5173.

## 8. 문서 신뢰 순서
1. 이 파일 + `docs/` (최신)
2. Claude 메모리(있으면)
3. `DEP_아키텍처.md` (12/11): ai LangGraph 설계(5장)·게이트웨이 설명은 유효. **이벤트(Redis Streams·outbox)와 extract 청킹·index_pending 부분은 옛 결정.**
4. `DEP_인수인계_20261118.md`: 11/18 Spring 시절 문서. 0장 규칙과 배경만 참고, 8·9·12·13장은 옛 결정.
5. 외부: 아키텍처 그림 https://claude.ai/artifact/JWFRusFDoNArPCA14n1UBU (12/11), Notion "notion 서비스 정리" https://app.notion.com/p/43317c018818818583c5fad54cff72b5 , 팀 공유 "DEP 모음집" https://app.notion.com/p/43617c01881881f585b0ecc45ba3693e
