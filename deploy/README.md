# 部署说明（Ubuntu / systemd）

仓库不含 `.env`，需单独放到服务器项目根目录（权限 600）。

```bash
# 推荐目录 /opt/divergence-map
cp -r . /opt/divergence-map && cd /opt/divergence-map
cp deploy/divergence-map.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now divergence-map
```

`deploy/start.sh` 读取 `.env` 后以 `MOCK=0`、`PORT=8080` 启动（监听 0.0.0.0）。
`deploy/healthcheck.sh` 为可选保活探针，可配 systemd timer 每 2 分钟执行一次。
