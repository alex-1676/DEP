package com.dep.insight.authz.core;

import dev.openfga.sdk.api.client.OpenFgaClient;
import dev.openfga.sdk.api.client.model.ClientTupleKey;
import dev.openfga.sdk.api.client.model.ClientTupleKeyWithoutCondition;
import dev.openfga.sdk.api.client.model.ClientWriteRequest;
import dev.openfga.sdk.api.configuration.ClientWriteOptions;
import dev.openfga.sdk.api.model.WriteRequestDeletes;
import dev.openfga.sdk.api.model.WriteRequestWrites;
import dev.openfga.sdk.errors.FgaInvalidParameterException;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutionException;
import org.springframework.stereotype.Component;

// 옛 튜플 집합과 새 튜플 집합의 차이만 OpenFGA에 반영한다
// SDK 타입(ClientTupleKey)으로 바꾸는 곳은 이 클래스 하나뿐 (규칙 코드는 SDK를 모름)
@Component
public class TupleWriter {

    // 멱등 옵션: 이미 있는 튜플 쓰기 / 없는 튜플 삭제를 오류 없이 넘어간다
    // → Kafka가 같은 메시지를 다시 줘도(재시도·재처리) 결과가 같다
    private static final ClientWriteOptions OPTIONS = new ClientWriteOptions()
            .onDuplicate(WriteRequestWrites.OnDuplicateEnum.IGNORE)
            .onMissing(WriteRequestDeletes.OnMissingEnum.IGNORE);

    private final OpenFgaClient client;

    public TupleWriter(OpenFgaClient client) {
        this.client = client;
    }

    // before = tuplesOf(옛 행), after = tuplesOf(새 행)
    // 생성: before 비어 있음 → 전부 쓰기 / 삭제: after 비어 있음 → 전부 삭제 / 수정: 차이만
    public void apply(Set<Tuple> before, Set<Tuple> after) {
        Set<Tuple> toWrite = new HashSet<>(after); // 새로 생긴 것 = after - before
        toWrite.removeAll(before);
        Set<Tuple> toDelete = new HashSet<>(before); // 사라진 것 = before - after
        toDelete.removeAll(after);

        // 제목 수정·자동 저장처럼 권한과 상관없는 변경은 여기서 끝 (page 메시지 대부분)
        if (toWrite.isEmpty() && toDelete.isEmpty()) {
            return;
        }

        // 쓰기와 삭제를 요청 하나로 보낸다 → OpenFGA가 한 트랜잭션으로 처리(둘 다 되거나 둘 다 안 됨)
        // 빈 목록은 넣지 않는다 (OpenFGA는 빈 writes/deletes를 거부)
        ClientWriteRequest request = new ClientWriteRequest();
        if (!toWrite.isEmpty()) {
            request.writes(toWrite.stream().map(TupleWriter::toWriteKey).toList());
        }
        if (!toDelete.isEmpty()) {
            request.deletes(toDelete.stream().map(TupleWriter::toDeleteKey).toList());
        }

        // SDK는 비동기(CompletableFuture). get()으로 끝날 때까지 기다려야
        // 실패 시 예외가 리스너까지 올라가 오프셋 커밋을 막고 재시도된다
        try {
            client.write(request, OPTIONS).get();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IllegalStateException("OpenFGA 쓰기 중단", e);
        } catch (FgaInvalidParameterException | ExecutionException e) {
            throw new IllegalStateException("OpenFGA 쓰기 실패: write=" + toWrite + " delete=" + toDelete, e);
        }
    }

    private static ClientTupleKey toWriteKey(Tuple t) {
        return new ClientTupleKey().user(t.user()).relation(t.relation())._object(t.object());
    }

    // 삭제용 키는 조건(condition)이 없는 별도 타입
    private static ClientTupleKeyWithoutCondition toDeleteKey(Tuple t) {
        return new ClientTupleKeyWithoutCondition().user(t.user()).relation(t.relation())._object(t.object());

    }
}