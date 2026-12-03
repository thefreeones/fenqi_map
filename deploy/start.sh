#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if [[ ! -f "$ROOT/.env" ]]; then
  echo "缺少 $ROOT/.env。请把本机密钥文件单独拷到服务器，不要打进压缩包。" >&2
  exit 1
fi
# 去掉 Windows 换行和可能的 UTF-8 BOM，避免 systemd/bash 读失败
sed -i 's/\r$//' "$ROOT/.env"
sed -i '1s/^\xEF\xBB\xBF//' "$ROOT/.env"
set -a
# shellcheck disable=SC1091
. "$ROOT/.env"
set +a
export MOCK="${MOCK:-0}"
export PORT="${PORT:-8080}"
if ! command -v node >/dev/null 2>&1; then
  echo "未找到 node，需要 Node.js ≥ 18" >&2
  exit 1
fi
exec node server.js
