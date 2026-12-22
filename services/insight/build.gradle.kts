plugins {
	java
	id("org.springframework.boot") version "4.2.0"
	id("io.spring.dependency-management") version "1.1.7"
}

group = "com.dep"
version = "0.0.1-SNAPSHOT"

java {
	toolchain {
		languageVersion = JavaLanguageVersion.of(25)
	}
}

repositories {
	mavenCentral()
}

dependencies {
	implementation("org.springframework.boot:spring-boot-starter-actuator")
	implementation("org.springframework.boot:spring-boot-starter-kafka")
	implementation("org.springframework.boot:spring-boot-starter-jackson") 
	implementation("dev.openfga:openfga-sdk:0.11.2") 
	implementation("dev.openfga:openfga-sdk:0.11.2")
	implementation("org.springframework.boot:spring-boot-starter-data-jdbc")   // Repository + @Query 네이티브 SQL (JPA 없음)
	implementation("org.springframework.boot:spring-boot-starter-restclient")  // 임베딩 서버 HTTP 호출 (RestClient)
	runtimeOnly("org.postgresql:postgresql")                                   // PostgreSQL JDBC 드라이버 (실행할 때만 필요)

	compileOnly("org.projectlombok:lombok")           // 추가: 컴파일할 때만 필요 (실행 jar에는 안 들어감)
	annotationProcessor("org.projectlombok:lombok")   // 추가: 컴파일 중 생성자 등을 만들어 넣음

	testImplementation("org.springframework.boot:spring-boot-starter-actuator-test")
	testImplementation("org.springframework.boot:spring-boot-starter-kafka-test")
	testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

tasks.withType<Test> {
	useJUnitPlatform()
}
