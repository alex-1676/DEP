package com.dep.insight.authz.notion;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

// notion.public.page_share 토픽 메시지의 before/after 행 하나 (개인 페이지 공유 1건)
// level(editor/viewer)은 받지 않는다: OpenFGA에는 둘 다 "볼 수 있음"으로만 넣고, 편집 확인은 notion이 자기 DB로 한다
@JsonIgnoreProperties(ignoreUnknown = true)
public record PageShareRow(
        @JsonProperty("page_id") String pageId, // 공유한 페이지
        @JsonProperty("user_id") String userId  // 공유받은 사람
) {
}
