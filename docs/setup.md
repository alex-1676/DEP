# 새 컴퓨터에서 로컬 개발 환경 만들기

2026-12-22 기준. 원래 개발 PC는 Windows + WSL2(Ubuntu).

## 0. 필요한 것

| 도구 | 원래 PC 버전 |
|---|---|
| Docker (+ compose) | 29.4 |
| Node.js / npm | 24.22 / 11.19 |
| Java (OpenJDK) | 25 (`/usr/lib/jvm/java-25-openjdk-amd64`, `.vscode/settings.json`이 이 경로를 씀. 다르면 고침) |
| DBeaver | DB 테이블 관리용 |

## 1. 받기

```bash
git clone https://github.com/alex-1676/DEP.git dep
cd dep
```

## 2. PostgreSQL 먼저 띄우기

```bash
cd infra
docker compose up -d postgres
```
- 볼륨이 처음 만들어질 때 `infra/postgres/init/01-databases.sql`이 실행된다. 계정(people, work, docs, notification, ai, keycloak, openfga, debezium, insight, 비밀번호는 로컬용 `imsi00`)과 DB, insight_db의 vector 확장을 만든다.
- 접속: `localhost:55432`, 관리자 `admin / imsi00`.

## 3. 서비스 테이블 만들기 (각 서비스 계정으로 실행해야 소유자가 맞음)

```bash
docker compose exec -T postgres psql -U docs    -d docs_db    < ../services/docs/sql/001_init.sql
docker compose exec -T postgres psql -U people  -d people_db  < ../services/people/sql/001_init.sql
docker compose exec -T postgres psql -U work    -d work_db    < ../services/work/sql/001_init.sql
docker compose exec -T postgres psql -U insight -d insight_db < ../services/insight/sql/001_init.sql
```
- docs SQL에는 CDC용 publication `dep_cdc`, REPLICA IDENTITY FULL, debezium GRANT, 팀스페이스 "전체" 기본 행이 들어 있다.
- DBeaver로 할 때도 각 서비스 계정으로 연결해서 실행한다(admin으로 만들면 소유자가 admin이 된다).

## 4. 나머지 인프라 띄우기

```bash
docker compose up -d
docker compose ps
```
- keycloak-config가 realm `dep`, client, 테스트 사용자(test1, test2 / imsi00)를 만든다.
- kafka-connect-config가 Debezium 커넥터 `docs-cdc`를 등록한다. 확인: `curl -s localhost:8083/connectors/docs-cdc/status`
- 3번을 먼저 해야 커넥터가 실패하지 않는다(publication이 있어야 함).

## 5. OpenFGA store와 모델 만들기

store id와 model id는 PC마다 새로 생긴다.
```bash
cd infra/openfga
docker run --rm --network infra_default -v "$PWD":/work -w /work \
  -e FGA_API_URL=http://openfga:8080 openfga/cli store create --name dep --model model.fga
```
- 출력의 `store.id`와 `model.authorization_model_id`를 `services/insight/src/main/resources/application-local.yml`의 `openfga.store-id`, `openfga.model-id`에 넣는다(`services/insight/.env`에도).
- 모델 테스트: `docker run --rm -v "$PWD":/work -w /work openfga/cli model test --tests model.test.fga.yaml`

## 6. 환경변수 파일

```bash
cp services/docs/.env.example   services/docs/.env
cp services/people/.env.example services/people/.env
cp services/work/.env.example   services/work/.env
cp services/insight/.env.example services/insight/.env   # 값을 채움 (로컬 실행은 application-local.yml을 쓰므로 서버 배포용)
```

## 7. 의존성 설치와 실행

| 서비스 | 위치 | 설치 | 실행 | 포트 |
|---|---|---|---|---|
| notion | `services/docs` | `npm install` | `npm run dev` | 3000 |
| people | `services/people` | `npm install` | `npm run dev` | 3001 |
| work | `services/work` | `npm install` | `npm run dev` | 3002 |
| insight | `services/insight` | (Gradle이 받음) | `./gradlew bootRun` | 8090 |
| dep-web | `dep-web` | `npm install` | `npm run dev` | 5173 |

- 기존 페이지에 마크다운 사본이 없으면: `cd services/docs && npm run build && npm run backfill:markdown`
- insight를 띄우면 권한 반영기가 기존 page·page_share 메시지를 처음부터 읽어 OpenFGA 튜플을 만든다.

## 8. 확인

- 브라우저 `http://localhost:5173`, test1 / imsi00 로그인
- Kafka 토픽: `docker compose exec kafka /opt/kafka/bin/kafka-topics.sh --bootstrap-server localhost:9092 --list`
- 컨슈머 지연: `docker compose exec kafka /opt/kafka/bin/kafka-consumer-groups.sh --bootstrap-server localhost:9092 --describe --group insight-authz`
- 튜플: `docker run --rm --network infra_default -e FGA_API_URL=http://openfga:8080 openfga/cli tuple read --store-id <store id>`
- 임베딩 서버(사내망에서만): `curl -s http://192.168.3.123:8001/v1/models`

## 사내망 밖에서

123 GPU 서버(임베딩·LLM)와 206 서버는 사내망 전용이라 밖에서는 접속이 안 된다. 그동안 임베딩이 필요한 시험은 할 수 없다. 대안이 필요하면 로컬 CPU로 같은 모델(KURE-v1, 1024차원)을 OpenAI 호환 서버(TEI 등)로 띄우고 `application-local.yml`의 `embedding.base-url`만 바꾸는 방법이 있다(사용자 결정 필요).

## 해외(사내망 밖) 작업 전에 미리 받을 것

미리 받아 두면 다운로드 속도 문제는 없어진다. 다만 123 GPU 서버(임베딩·LLM)는 속도가 아니라 **접속 자체가 안 되므로** 로컬 대체 모델이 따로 필요하다.

### 1. 지금 쓰는 Docker 이미지 (필수, 약 5.3GB)
```bash
docker pull pgvector/pgvector:1.0.0-pg18
docker pull quay.io/keycloak/keycloak:26.8.2
docker pull adorsys/keycloak-config-cli:6.6.0-26.8.1
docker pull openfga/openfga:v1.23.1
docker pull openfga/cli:latest
docker pull apache/kafka:4.4.0
docker pull quay.io/debezium/connect:3.7.1.Final
docker pull curlimages/curl:8.17.0
docker pull redis:8          # 동시편집 Pod 2대 테스트용
```
`cd infra && docker compose pull`로 compose에 있는 것은 한 번에 받을 수 있다.

### 2. 지금 코드의 라이브러리 (필수)
- Node: `services/docs`, `services/people`, `services/work`, `dep-web`에서 각각 `npm install`
- Gradle: `services/insight`에서 `./gradlew build -x test` 한 번(Gradle 9.9.4 배포본과 의존성이 `~/.gradle`에 저장됨)

### 3. 앞으로 만들 서비스용 (예상, 버전은 만들 때 확정)
| 대상 | 받을 것 | 크기 감 |
|---|---|---|
| 우리 서비스 이미지 빌드 | `eclipse-temurin:25-jre`, `node:24-alpine`, `python:3.13-slim` | 각 수십~수백 MB |
| ai (Python) | Python 3.13, `uv`, 패키지: langgraph, openai, mcp, fastapi, uvicorn, sse-starlette, httpx, slack-bolt | 수백 MB |
| extract (Python) | docling(PyTorch 포함), pymupdf, (OCR) paddleocr 후보. docling 레이아웃 모델은 첫 실행 때 받으므로 `docling-tools models download`로 미리 | 수 GB |
| LLM 게이트웨이 (Spring) | Resilience4j, Bucket4j, 토크나이저 라이브러리. 프로젝트를 만들 때 Gradle이 받음(작음, 현지에서 받아도 됨) | 작음 |
| insight 남은 것 | 추가 의존성 없음(이미 받은 것으로 충분) | |

### 4. 123 서버 대신 쓸 로컬 모델 (사내망 밖에서 임베딩·LLM 시험이 필요하면)
| 용도 | 받을 것 | 크기 |
|---|---|---|
| 임베딩 (KURE-v1, 같은 1024차원) | TEI CPU 이미지 `ghcr.io/huggingface/text-embeddings-inference`의 cpu 태그 + Hugging Face 모델 `nlpai-lab/KURE-v1` | 이미지 약 1GB + 모델 약 2.3GB |
| LLM (작은 모델) | `ollama/ollama` 이미지(또는 Ollama 설치) + 노트북 메모리에 맞는 Gemma 작은 모델 | 수 GB |
둘 다 OpenAI 호환 API라 `application-local.yml`의 `embedding.base-url`만 바꾸면 insight 코드는 그대로다. 노트북 CPU로는 임베딩이 느리다(청크 수십 개에 수 초~수십 초).
