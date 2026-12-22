package com.dep.insight.authz.core;

// OpenFGA 관계 튜플 하나: "누가(user) - 어떤 관계(relation) - 무엇에(object)"
// 예) user:호영 owner page:p1 / user:* viewer page:t1 / page:p1 parent page:p2
// record라 세 값이 같으면 equals가 true → Set 차집합으로 쓰기·삭제할 튜플을 계산할 수 있다
// SDK 타입(ClientTupleKey) 대신 자체 타입을 써서 규칙 코드가 SDK에 의존하지 않게 한다
public record Tuple(String user, String relation, String object) {

    // "타입:id" 문자열 조합을 한곳에서만 한다 (콜론 누락 같은 실수 방지)
    public static Tuple of(String userType, String userId, String relation, String objectType, String objectId) {
        return new Tuple(userType + ":" + userId, relation, objectType + ":" + objectId);
    }
}
