package com.dep.insight.common;

import dev.openfga.sdk.api.client.OpenFgaClient;
import dev.openfga.sdk.api.configuration.ClientConfiguration;
import dev.openfga.sdk.errors.FgaInvalidParameterException;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

// OpenFGA 클라이언트를 빈으로 등록한다. 반영기(authz, 쓰기)와 검색(search, ListObjects)이 같이 쓴다
@Configuration
@EnableConfigurationProperties(OpenFgaProperties.class) // OpenFgaProperties를 yml 값으로 채워 빈으로 등록
public class OpenFgaConfig {

    // 싱글톤 하나를 앱 전체에서 재사용 (내부에 HTTP 커넥션 풀, 스레드 안전)
    // 설정이 잘못되면 여기서 예외 → 앱 시작 실패(fail-fast)
    @Bean
    public OpenFgaClient openFgaClient(OpenFgaProperties props) throws FgaInvalidParameterException {
        ClientConfiguration config = new ClientConfiguration()
                .apiUrl(props.apiUrl())
                .storeId(props.storeId())                 // 호출마다 store id를 넘기지 않아도 됨
                .authorizationModelId(props.modelId());   // 이 모델 버전으로만 Write/Check
        return new OpenFgaClient(config);
    }
}
