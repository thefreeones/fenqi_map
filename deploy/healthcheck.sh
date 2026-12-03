#!/usr/bin/env bash
# 分歧地图保活探针：站点无响应时自动重启 divergence-map.service
# 由 divergence-map-health.timer 每 2 分钟触发一次。
set -uo pipefail

SERVICE="divergence-map"
URL="http://127.0.0.1/"
UNIT_PATH="/etc/systemd/system/${SERVICE}.service"

log() { logger -t divergence-health -p daemon.notice "$*"; }

# 服务本身没在跑 -> 直接拉起（正常情况下 systemd 的 Restart=always 已处理）
if ! systemctl is-active --quiet "$SERVICE"; then
  log "service inactive, starting"
  systemctl start "$SERVICE"
  exit 0
fi

# 1 次探针 + 1 次复核，避免瞬时抖动导致误重启
probe() {
  curl -fsS -m 8 -o /dev/null "$URL"
}

if probe; then
  exit 0
fi
sleep 4
if probe; then
  log "probe failed once then recovered, no action"
  exit 0
fi

log "probe failed twice, restarting $SERVICE"
# 让 systemd 认为这是它自己发起的重启：重启后 Restart=always 继续生效
systemctl restart "$SERVICE"
sleep 5
if probe; then
  log "restart ok"
else
  log "restart attempted but site still unreachable"
  exit 1
fi
