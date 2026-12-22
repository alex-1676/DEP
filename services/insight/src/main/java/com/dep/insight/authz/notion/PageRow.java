package com.dep.insight.authz.notion;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

// notion.public.page 토픽 메시지의 before/after 행 하나 (같은 클래스로 둘 다 받는다)
// 권한 계산에 필요한 컬럼만 선언. 이 4개 컬럼은 CDC 계약 목록 대상(이름이 바뀌면 반영기가 깨짐)
@JsonIgnoreProperties(ignoreUnknown = true) // title, version 등 선언 안 한 키는 무시 (tolerant reader)
public record PageRow(
        String id,
        @JsonProperty("teamspace_id") String teamspaceId, // null이면 개인 페이지
        @JsonProperty("parent_id") String parentId,       // 상위 페이지 (하위 페이지 권한 상속용)
        @JsonProperty("created_by") String createdBy      // 개인 페이지의 owner
) {
}



