package com.dep.insight.common;

import dev.openfga.sdk.errors.FgaApiValidationError;
import lombok.extern.slf4j.Slf4j;
import org.apache.kafka.clients.admin.NewTopic;
import org.apache.kafka.common.TopicPartition;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.core.KafkaTemplate;
import org.springframework.kafka.listener.DeadLetterPublishingRecoverer;
import org.springframework.kafka.listener.DefaultErrorHandler;
import org.springframework.util.backoff.ExponentialBackOff;
import tools.jackson.core.JacksonException;

// 모든 KafkaListener의 실패 처리 (Spring Boot가 리스너 컨테이너에 자동 연결)
// 기준 = 예외 타입: 재시도 제외 예외 → 바로 DLT / 그 외 → 성공할 때까지 재시도(커밋 안 함 → 유실·순서 역전 없음)
@Slf4j
@Configuration
public class KafkaErrorConfig {

    @Bean
    public DefaultErrorHandler kafkaErrorHandler(KafkaTemplate<Object, Object> kafkaTemplate) {
        // DLT 토픽 = 원래 토픽 + "-dlt". 파티션 -1 = 키로 자동 선택
        DeadLetterPublishingRecoverer recoverer = new DeadLetterPublishingRecoverer(kafkaTemplate,
                (record, ex) -> new TopicPartition(record.topic() + "-dlt", -1));

        // 지수 백오프: 1초부터 2배씩, 최대 60초, 횟수 제한 없음 (장애 복구를 기다리며 요청 폭주 방지)
        ExponentialBackOff backOff = new ExponentialBackOff(1_000L, 2.0);
        backOff.setMaxInterval(60_000L);

        DefaultErrorHandler handler = new DefaultErrorHandler(recoverer, backOff);
        // 재시도 제외 = 원인이 메시지 자체라 언제 재시도해도 실패하는 예외 (예외의 cause까지 따라가 판단)
        //  JacksonException: JSON 파싱 실패 / FgaApiValidationError: OpenFGA 400, 튜플 값 형식 오류
        handler.addNotRetryableExceptions(JacksonException.class, FgaApiValidationError.class);
        // 재시도마다 경고 로그 (기본은 INFO 한 줄이라 원인이 안 보임)
        handler.setRetryListeners((record, ex, attempt) ->
                log.warn("메시지 처리 재시도 {}회: topic={} partition={} offset={} cause={}",
                        attempt, record.topic(), record.partition(), record.offset(), ex.getMessage()));
        return handler;
    }

    // DLT 토픽 생성: Kafka 자동 생성이 꺼져 있어 미리 만들어야 함. 시작 시 없는 것만 생성
    @Bean
    public NewTopic notionPageDlt() {
        return TopicBuilder.name("notion.public.page-dlt").partitions(1).replicas(1).build();
    }

    @Bean
    public NewTopic notionPageShareDlt() {
        return TopicBuilder.name("notion.public.page_share-dlt").partitions(1).replicas(1).build();
    }
}