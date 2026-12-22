package com.dep.insight.authz.notion;

import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.stereotype.Component;

import com.dep.insight.authz.core.TupleWriter;

import lombok.RequiredArgsConstructor;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

//notion CDC 이벤트 -> OpenFGA 튜플 반영

@Component
@RequiredArgsConstructor
public class NotionAuthzListener {
    
    private final JsonMapper jsonMapper; //JSON 문자열 -> 객체 변환기
    private final TupleWriter tupleWriter; // OpenFGA에 튜플 쓰기.삭제

    @KafkaListener(id= "authz-page", groupId = "insight-authz" , topics = "notion.public.page")
    public void onPage(ConsumerRecord<String, String> record) {
        
        if (record.value() == null) {
            return;
        }

        JsonNode root = jsonMapper.readTree(record.value());
        // root = 위 문장을 트리로 바꾼 것.
        // JSON이 깨져있으면 여기서 예외 -> KafkaErrorConfig가 바로 DLT로 보냄
        
        PageRow before = toRow(root.get("before"), PageRow.class);

        PageRow after = toRow(root.get("after"), PageRow.class);

        tupleWriter.apply(NotionTupleRules.tuplesOf(before), NotionTupleRules.tuplesOf(after));

    }
    // 예외 없이 끝나면 -> spring-kafka가 이 메시지의 오프셋을 커밋하고 다음 메시지를 꺼냄

    @KafkaListener(id = "authz-page-share", groupId = "insight-authz", topics = "notion.public.page_share")
    public void onPageShare(ConsumerRecord<String,String> record) {
        if (record.value() == null) {
            return;
        }
        JsonNode root = jsonMapper.readTree(record.value());
        PageShareRow before = toRow(root.get("before"), PageShareRow.class);
        PageShareRow after = toRow(root.get("after"), PageShareRow.class);

        tupleWriter.apply(NotionTupleRules.tuplesOf(before), NotionTupleRules.tuplesOf(after));
        
    }





    // JSON 칸 하나 → record 객체. 칸이 없거나 null이면 null을 돌려줌
    private <T> T toRow(JsonNode node, Class<T> type) {
        if (node == null || node.isNull()) {
            return null;
        }
        return jsonMapper.treeToValue(node, type);
    }
}
