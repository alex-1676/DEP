package com.dep.insight.embedding;

import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "embedding")
public record EmbeddingProperties (

    String baseUrl, // OpenAI 호환 /v1/embbeddings 가 있는 주소
    String model // 요청 본문의 model 값
) {}

