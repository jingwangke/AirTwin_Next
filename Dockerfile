FROM maven:3.9-eclipse-temurin-21@sha256:99e61abcff91a9b1333463bd8451fb18495d6eba9250ac66a338b518f8278320 AS build
WORKDIR /build
COPY pom.xml .
COPY ruoyi-common/ ruoyi-common/
COPY ruoyi-system/ ruoyi-system/
COPY ruoyi-framework/ ruoyi-framework/
COPY ruoyi-quartz/ ruoyi-quartz/
COPY ruoyi-generator/ ruoyi-generator/
COPY ruoyi-admin/ ruoyi-admin/
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp -DskipTests package

FROM eclipse-temurin:21-jre@sha256:f37956012e0cb88400e5b3689aeae2d2d735364c1922ae2225536163b5a99f56
WORKDIR /app
RUN groupadd --gid 10001 airtwin && useradd --uid 10001 --gid airtwin --no-create-home airtwin \
    && mkdir -p /app/runtime/uploads /app/runtime/logs && chown -R airtwin:airtwin /app
COPY --from=build --chown=airtwin:airtwin /build/ruoyi-admin/target/ruoyi-admin.jar /app/api.jar
USER airtwin
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/api.jar"]
