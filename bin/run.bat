@echo off
setlocal
cd /d "%~dp0..\airtwin-api\target"
if not exist airtwin-api.jar (
    echo Build AirTwin first: mvn -DskipTests package
    exit /b 1
)
set "JAVA_OPTS=-Xms256m -Xmx1024m -XX:MetaspaceSize=128m -XX:MaxMetaspaceSize=512m"
java %JAVA_OPTS% -jar airtwin-api.jar
exit /b %ERRORLEVEL%
