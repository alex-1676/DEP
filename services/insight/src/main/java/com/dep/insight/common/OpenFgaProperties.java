package com.dep.insight.common;

import org.springframework.boot.context.properties.ConfigurationProperties;

// application.yml의 openfga.* 값을 담는 설정 객체 (api-url → apiUrl처럼 이름 자동 매핑)
// 실제 등록은 OpenFgaConfig의 @EnableConfigurationProperties가 한다
@ConfigurationProperties(prefix = "openfga")
public record OpenFgaProperties(
        String apiUrl,   // OpenFGA HTTP 주소 (로컬 http://localhost:8080)
        String storeId,  // 튜플과 모델을 담는 store id (fga store create로 생성)
        String modelId   // 사용할 모델 버전 id. 고정해 두고 모델 배포 때 교체(A안)
) {
}
