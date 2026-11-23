#!/usr/bin/env bash
# ============================================================================
#  agent-cloud-mini 微服务起停脚本（Linux / macOS）
#
#  用法:
#    ./yudao-services.sh start     启动 gateway + system-server + infra-server
#    ./yudao-services.sh stop      停止（优先按 pid 文件，其次按监听端口兜底）
#    ./yudao-services.sh restart   重启
#    ./yudao-services.sh status    查看 pid / 端口 / actuator 健康
#
#  说明:
#    - 所有路径都由脚本自身位置推导，工作区路径含中文/空格也没问题
#    - 端口取自各模块 src/main/resources/application.yaml：
#        gateway 38080、system-server 38081、infra-server 38082
#    - 重要: 执行 mvn package/install 之前必须先停服务，否则
#      spring-boot:repackage 无法重命名运行中的 jar，会留下坏的瘦 jar
# ============================================================================
set -u

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
PROJ="${ROOT}/agent-cloud-mini"

# ---- 端口（需与各模块 application.yaml 保持一致）----
GW_PORT=38080
SYS_PORT=38081
INFRA_PORT=38082

# ---- jar ----
GW_JAR="${PROJ}/yudao-gateway/target/yudao-gateway.jar"
SYS_JAR="${PROJ}/yudao-module-system/yudao-module-system-server/target/yudao-module-system-server.jar"
INFRA_JAR="${PROJ}/yudao-module-infra/yudao-module-infra-server/target/yudao-module-infra-server.jar"

# ---- 日志与 pid（日志名与之前保持一致，放在工作区根目录）----
GW_LOG="${ROOT}/gw.out.log"
SYS_LOG="${ROOT}/ms-system.out.log"
INFRA_LOG="${ROOT}/ms-infra.out.log"
GW_PID="${ROOT}/.gw.pid"
SYS_PID="${ROOT}/.ms-system.pid"
INFRA_PID="${ROOT}/.ms-infra.pid"

# ---- java ----
if [ -n "${JAVA_HOME:-}" ] && [ -x "${JAVA_HOME}/bin/java" ]; then
    JAVA_BIN="${JAVA_HOME}/bin/java"
else
    JAVA_BIN="java"
fi

ACTION="${1:-status}"

port_listening() {
    local port="$1"
    if command -v ss >/dev/null 2>&1; then
        ss -ltn 2>/dev/null | grep -qE "[:.]${port}[[:space:]]"
    else
        netstat -ltn 2>/dev/null | grep -qE "[:.]${port}[[:space:]]"
    fi
}

pid_of_port() {
    local port="$1"
    if command -v lsof >/dev/null 2>&1; then
        lsof -ti:"${port}" 2>/dev/null | head -n1
    elif command -v fuser >/dev/null 2>&1; then
        fuser -n tcp "${port}" 2>/dev/null | tr -d ' '
    fi
}

health_of() {
    local port="$1"
    if command -v curl >/dev/null 2>&1; then
        curl -s -o /dev/null -w '%{http_code}' --max-time 5 "http://127.0.0.1:${port}/actuator/health" 2>/dev/null
    else
        echo "-"
    fi
}

show_one() {
    local port="$1" name="$2" pidfile="$3"
    local pid=""
    [ -f "${pidfile}" ] && pid="$(cat "${pidfile}" 2>/dev/null)"
    if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
        echo "  ${name}  :${port}  RUNNING pid=${pid}  health=$(health_of "${port}")"
    elif port_listening "${port}"; then
        echo "  ${name}  :${port}  LISTENING pid=$(pid_of_port "${port}")  health=$(health_of "${port}")"
    else
        echo "  ${name}  :${port}  not running"
    fi
}

do_status() {
    echo "==== status ===="
    show_one "${GW_PORT}"    "gateway       " "${GW_PID}"
    show_one "${SYS_PORT}"   "system-server " "${SYS_PID}"
    show_one "${INFRA_PORT}" "infra-server  " "${INFRA_PID}"
}

start_one() {
    local name="$1" jar="$2" log="$3" pidfile="$4"
    if [ ! -f "${jar}" ]; then
        echo "  [ERROR] jar 不存在: ${jar}"
        echo "          请先构建，例如: (cd \"${PROJ}\" && mvn -pl yudao-module-system/yudao-module-system-server -am package -DskipTests)"
        return 1
    fi
    nohup "${JAVA_BIN}" -jar "${jar}" --spring.profiles.active=local > "${log}" 2>&1 &
    echo $! > "${pidfile}"
    echo "  [start] ${name}  pid=$(cat "${pidfile}")  log=${log}"
}

wait_ports() {
    local timeout="${1:-90}" waited=0
    while [ "${waited}" -lt "${timeout}" ]; do
        if port_listening "${SYS_PORT}" && port_listening "${INFRA_PORT}" && port_listening "${GW_PORT}"; then
            return 0
        fi
        sleep 3
        waited=$((waited + 3))
    done
    return 1
}

do_stop() {
    echo "==== stop ===="
    local pair name port pidfile pid
    for pair in "gateway:${GW_PORT}:${GW_PID}" "system-server:${SYS_PORT}:${SYS_PID}" "infra-server:${INFRA_PORT}:${INFRA_PID}"; do
        name="${pair%%:*}"; rest="${pair#*:}"; port="${rest%%:*}"; pidfile="${rest##*:}"
        pid=""
        [ -f "${pidfile}" ] && pid="$(cat "${pidfile}" 2>/dev/null)"
        if [ -z "${pid}" ]; then
            pid="$(pid_of_port "${port}")"
        fi
        if [ -n "${pid}" ] && kill -0 "${pid}" 2>/dev/null; then
            echo "  [stop] ${name} pid=${pid} (port ${port})"
            kill "${pid}" 2>/dev/null
        else
            echo "  [stop] ${name} not running"
        fi
        rm -f "${pidfile}"
    done

    # 等待退出，仍未退出则强杀
    sleep 3
    for port in "${GW_PORT}" "${SYS_PORT}" "${INFRA_PORT}"; do
        if port_listening "${port}"; then
            pid="$(pid_of_port "${port}")"
            if [ -n "${pid}" ]; then
                echo "  [kill -9] port ${port} pid=${pid}"
                kill -9 "${pid}" 2>/dev/null
            fi
        fi
    done
}

case "${ACTION}" in
    start)
        echo "==== start yudao services ===="
        echo "  workspace : ${ROOT}"
        echo "  java      : ${JAVA_BIN}"
        start_one "yudao-system-server" "${SYS_JAR}"   "${SYS_LOG}"   "${SYS_PID}"
        start_one "yudao-infra-server"  "${INFRA_JAR}" "${INFRA_LOG}" "${INFRA_PID}"
        start_one "yudao-gateway"       "${GW_JAR}"    "${GW_LOG}"    "${GW_PID}"
        echo "  等待启动（最长 90s）..."
        wait_ports 90 && echo "  端口已就绪" || echo "  警告: 超时仍有端口未监听，请看日志"
        do_status
        ;;
    stop)
        do_stop
        do_status
        ;;
    restart)
        do_stop
        sleep 2
        echo "==== start yudao services ===="
        start_one "yudao-system-server" "${SYS_JAR}"   "${SYS_LOG}"   "${SYS_PID}"
        start_one "yudao-infra-server"  "${INFRA_JAR}" "${INFRA_LOG}" "${INFRA_PID}"
        start_one "yudao-gateway"       "${GW_JAR}"    "${GW_LOG}"    "${GW_PID}"
        echo "  等待启动（最长 90s）..."
        wait_ports 90 && echo "  端口已就绪" || echo "  警告: 超时仍有端口未监听，请看日志"
        do_status
        ;;
    status)
        do_status
        ;;
    *)
        echo "usage: $0 [start|stop|restart|status]"
        exit 1
        ;;
esac
