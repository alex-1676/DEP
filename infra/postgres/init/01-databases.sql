-- 서비스마다 계정 1개 + 데이터베이스 1개
-- 각 계정은 자기 데이터베이스의 주인이고, 남의 데이터베이스에는 접속할 수 없음
-- (이 파일은 볼륨이 비어 있는 첫 실행 때만 실행됨)

CREATE USER people WITH PASSWORD 'imsi00';
CREATE DATABASE people_db OWNER people;

CREATE USER work WITH PASSWORD 'imsi00';
CREATE DATABASE work_db OWNER work;

CREATE USER docs WITH PASSWORD 'imsi00';
CREATE DATABASE docs_db OWNER docs;

CREATE USER notification WITH PASSWORD 'imsi00';
CREATE DATABASE notification_db OWNER notification;

CREATE USER ai WITH PASSWORD 'imsi00';
CREATE DATABASE ai_db OWNER ai; 

CREATE USER keycloak WITH PASSWORD 'imsi00';
CREATE DATABASE keycloak_db OWNER keycloak;


CREATE USER openfga WITH PASSWORD 'imsi00';
CREATE DATABASE openfga_db OWNER openfga;

-- CDC(Debezium) 전용 계정: WAL 읽기 권한만. 표 읽기 권한은 각 서비스 DB에서 따로 줌
CREATE USER debezium WITH LOGIN REPLICATION PASSWORD 'imsi00';


CREATE USER insight WITH PASSWORD 'imsi00';
CREATE DATABASE insight_db OWNER insight;

-- PostgreSQL은 기본으로 "모든 계정이 모든 데이터베이스에 접속 가능"이라서 그 권한을 뺌
-- (주인 계정과 관리자 admin은 계속 접속 가능)
REVOKE CONNECT ON DATABASE people_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE work_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE docs_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE notification_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE ai_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE keycloak_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE openfga_db FROM PUBLIC;
REVOKE CONNECT ON DATABASE insight_db FROM PUBLIC;

GRANT CONNECT ON DATABASE docs_db TO debezium;


-- insight_db 벡터 검색용 확장 (관리자만 생성 가능)
\connect insight_db
CREATE EXTENSION IF NOT EXISTS vector;