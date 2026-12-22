package com.dep.insight.authz.notion;

import com.dep.insight.authz.core.Tuple;
import java.util.HashSet;
import java.util.Set;

// 변환 규칙: DB 행 하나 → 그 행이 의미하는 튜플 집합
// 상태 없는 순수 함수라 static. Spring·Kafka·OpenFGA 없이 단위 테스트 가능
// 색인(acl_keys)도 같은 판단(teamspaceId 유무)을 써야 검색 필터와 튜플이 어긋나지 않는다
public final class NotionTupleRules {

    private NotionTupleRules() {
    }

    // page 행 → 튜플
    // null(생성의 before, 삭제의 after)이면 빈 집합 → 호출 쪽은 "새 집합 - 옛 집합" 계산 하나로 c/u/d를 모두 처리
    // trashed_at은 보지 않는다: 휴지통은 색인이 청크를 지워 처리하고, 튜플은 남겨서 복원 시 권한도 그대로 돌아온다
    public static Set<Tuple> tuplesOf(PageRow row) {
        Set<Tuple> tuples = new HashSet<>();
        if (row == null) {
            return tuples;
        }
        // 팀스페이스 페이지: 직원 전원 보기. 검색에서는 acl_keys의 public으로 처리되어 ListObjects 목록에 안 들어감
        if (row.teamspaceId() != null) {
            tuples.add(Tuple.of("user", "*", "viewer", "page", row.id()));
            return tuples;
        }
        // 개인 페이지: 작성자가 owner. created_by가 없으면 owner 튜플 없음 → 아무도 못 봄(fail-closed)
        if (row.createdBy() != null) {
            tuples.add(Tuple.of("user", row.createdBy(), "owner", "page", row.id()));
        }
        // 하위 페이지: 부모 연결만 저장. "부모를 볼 수 있으면 자식도"는 모델의 granted from parent로 OpenFGA가 계산
        if (row.parentId() != null) {
            tuples.add(Tuple.of("page", row.parentId(), "parent", "page", row.id()));
        }
        return tuples;
    }

    // page_share 행 → 튜플. 공유 1건 = 튜플 1개 (하위 페이지는 OpenFGA가 parent 튜플로 상속 계산)
    public static Set<Tuple> tuplesOf(PageShareRow row) {
        Set<Tuple> tuples = new HashSet<>();
        if (row == null) {
            return tuples;
        }
        tuples.add(Tuple.of("user", row.userId(), "shared_viewer", "page", row.pageId()));
        return tuples;
    }
}
