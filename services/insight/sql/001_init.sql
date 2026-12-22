-- insight_db 색인 테이블
-- 원본(page / issue / comment / file)을 청크로 잘라 임베딩과 함께 저장

-- 원본(문서) 1건당 1행: 어댑터가 계산한 공통 값 + 마지막 반영 위치
-- 청크를 만들 때 제목·권한 이름표·숨김 여부를 여기서 꺼냄 (소스 종류와 무관)
CREATE TABLE index_source (
    source_type       VARCHAR(20)  NOT NULL,                -- page / issue / comment / file
    source_id         VARCHAR(100) NOT NULL,                -- 원본 기본키
    title             TEXT,                                 -- NULL = 메타 아직 안 옴
    acl_keys          TEXT[],                               -- NULL = 메타 아직 안 옴 → 청크는 아무에게도 안 보임
    url               TEXT,
    hidden            BOOLEAN      NOT NULL DEFAULT false,  -- 휴지통 등: 청크는 두고 검색에서만 숨김
    source_updated_at TIMESTAMPTZ,
    meta_version      BIGINT,                               -- 마지막 반영한 메타 메시지의 source.lsn
    body_version      BIGINT,                               -- 마지막 반영한 본문 메시지의 source.lsn
    deleted           BOOLEAN      NOT NULL DEFAULT false,  -- 원본 영구 삭제 → 청크 지우고 true
    indexed_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    PRIMARY KEY (source_type, source_id)
);

-- 검색 단위: 원본 1건을 자른 조각 + 벡터
CREATE TABLE chunk (
    id                BIGSERIAL    PRIMARY KEY,
    source_type       VARCHAR(20)  NOT NULL,
    source_id         VARCHAR(100) NOT NULL,
    source_version    BIGINT       NOT NULL,            -- 이 청크를 만든 변경의 source.lsn
    chunk_index       INT          NOT NULL,            -- 원본 안 순서 (0부터)
    group_key         VARCHAR(130) NOT NULL,            -- 검색 결과 묶음 기준: 'page:<id>', 댓글은 'issue:<이슈 id>'
    title             TEXT         NOT NULL,            -- 원본 제목 (댓글은 이슈 제목)
    heading           TEXT,                             -- 청크가 속한 제목 경로 "회의 > 결정 사항"
    content           TEXT         NOT NULL,            -- 청크 본문 (마크다운)
    content_hash      CHAR(64)     NOT NULL,            -- 임베딩한 텍스트의 SHA-256: 같으면 임베딩 재사용
    embedding         VECTOR(1024) NOT NULL,            -- kure-v1 벡터
    acl_keys          TEXT[]       NOT NULL,            -- 볼 수 있는 조건: 'public' 또는 OpenFGA 객체 '<type>:<id>' (소스별 규칙이 정함)
    metadata          JSONB        NOT NULL DEFAULT '{}', -- 소스별 필터 값 (이슈 상태·담당자 등)
    url               TEXT         NOT NULL,            -- 원본 화면 링크
    source_updated_at TIMESTAMPTZ  NOT NULL,            -- 원본 수정 시각 (최신성 정렬)
    indexed_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
    UNIQUE (source_type, source_id, chunk_index)
);

-- 벡터 검색 (코사인 거리, HNSW)
CREATE INDEX idx_chunk_embedding ON chunk USING hnsw (embedding vector_cosine_ops);
-- 권한 필터 (acl_keys && 내 키 목록)
CREATE INDEX idx_chunk_acl ON chunk USING gin (acl_keys);
-- 원본 단위 교체·삭제
CREATE INDEX idx_chunk_source ON chunk (source_type, source_id);
-- 이슈 제목이 바뀔 때 그 이슈의 댓글 청크 찾기
CREATE INDEX idx_chunk_group ON chunk (group_key);

