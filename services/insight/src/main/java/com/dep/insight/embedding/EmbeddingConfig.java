package com.dep.insight.embedding;

import java.net.http.HttpClient;
import java.time.Duration;

import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.web.client.RestClient;

// 임베딩 서버(지금 123 vLLM, 추후 LLM 게이트웨이) 호출용 RestClient를 빈으로 등록
@Configuration
@EnableConfigurationProperties(EmbeddingProperties.class) // EmbeddingProperties를 yml 값으로 채워 빈으로 등록
public class EmbeddingConfig {

    private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(3);  // 연결 자체가 안 되면 빨리 실패
    private static final Duration READ_TIMEOUT = Duration.ofSeconds(30);    // 연결 후 응답 대기 (GPU 계산 시간 포함)

    @Bean
    public RestClient embeddingRestClient(RestClient.Builder builder, EmbeddingProperties props) {
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(CONNECT_TIMEOUT)
                .build();

        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        requestFactory.setReadTimeout(READ_TIMEOUT);

        return builder
                .baseUrl(props.baseUrl())        // http://192.168.3.123:8001
                .requestFactory(requestFactory)
                .build();
    }

}