#!/usr/bin/env bash
# 第一次运行会自动建虚拟环境并安装依赖
# 停止正在运行的服务: ./start.sh --break
# 非默认端口: EASYAE_PORT=8767 ./start.sh [--break]
cd "$(dirname "$0")" || exit 1

PORT="${EASYAE_PORT:-8766}"

listening_pids() {
  lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null
}

stop_server() {
  local port="$1" pids pid cmd still waited
  if ! command -v lsof >/dev/null 2>&1; then
    echo "找不到 lsof，无法按端口查找进程。" >&2
    return 1
  fi

  pids="$(listening_pids "$port" | tr '\n' ' ')"
  if [ -z "${pids// /}" ]; then
    echo "端口 $port 上没有正在运行的服务。"
    return 0
  fi

  # 只结束 easyFastAE 自己的进程，避免误杀占用同一端口的其它程序
  for pid in $pids; do
    cmd="$(ps -p "$pid" -o command= 2>/dev/null || true)"
    case "$cmd" in
      *app.py*) ;;
      *)
        echo "端口 $port 被其它进程占用（PID ${pid}）：$cmd" >&2
        if [ "${EASYAE_FORCE:-0}" != "1" ]; then
          echo "为安全起见没有结束它；确认后可用 EASYAE_FORCE=1 ./start.sh --break" >&2
          return 2
        fi
        echo "EASYAE_FORCE=1，仍然结束它。"
        ;;
    esac
  done

  echo "正在停止端口 $port 上的进程（PID: ${pids% }）…"
  kill $pids 2>/dev/null || true
  waited=0
  while [ "$waited" -lt 50 ]; do
    sleep 0.1
    still="$(listening_pids "$port" | tr '\n' ' ')"
    if [ -z "${still// /}" ]; then
      echo "已停止。"
      return 0
    fi
    waited=$((waited + 1))
  done

  echo "进程没有在 5 秒内退出，强制结束…"
  kill -9 $still 2>/dev/null || true
  sleep 0.5
  if [ -z "$(listening_pids "$port" | tr '\n' ' ' | sed 's/ //g')" ]; then
    echo "已停止。"
    return 0
  fi
  echo "停止失败，请手动检查端口 $port。" >&2
  return 1
}

case "${1:-}" in
  --break|-b)
    stop_server "$PORT"
    exit $?
    ;;
esac

[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
python app.py --open "$@"
