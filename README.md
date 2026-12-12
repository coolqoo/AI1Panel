# ai1Panel

自托管的 **多台 1Panel 统一管理后台**。首页可同屏巡检多台服务器，点进任意一台进入完整的单节点运维工作台（概览监控、容器与编排、网站与证书、文件、应用、日志、终端、计划任务）。

- 单个 Docker 容器，SQLite 存储，零外部依赖
- 支持裸 IP、非标准端口、自签名证书（按节点开关）、内网 / Tailscale 节点
- 1Panel V2 API 密钥签名自动识别：新版 HMAC-SHA256 与旧版 MD5
- 单管理员 + 可选 TOTP 两步验证；所有 API 密钥 AES-256-GCM 加密落盘；操作审计
- 浅色和深色双主题，`⌘K` 全局跳转（例如输入「香港 容器」）

> 参考了 [IsKenKenYa/1Panel-Client](https://github.com/IsKenKenYa/1Panel-Client/tree/architecture-governance-20261203) 的 1Panel V2 接口契约，并对照 1Panel 上游 `dev-v2` 源码校验了认证、日志流与终端协议。

## 快速开始（Docker）

### 直接使用 GitHub 镜像

GitHub Actions 在 PR 中只构建、不推送。合入 `main` 后，工作流将 `linux/amd64` 和 `linux/arm64` 镜像发布到 GHCR。Docker 会按宿主机架构自动选择。

```bash
docker pull ghcr.io/coolqoo/ai1panel:latest
docker run -d --name ai1panel --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -v ai1panel-data:/data \
  ghcr.io/coolqoo/ai1panel:latest
```

在宿主机访问 `http://127.0.0.1:3000` 初始化管理员。远程访问建议使用 HTTPS 反向代理或 SSH 隧道。上例使用命名卷 `ai1panel-data`，不会自动读取已有的 `./data` 目录；升级现有实例请沿用原数据挂载和主密钥。

GHCR 新包默认私有，即使仓库公开也是如此。如拉取提示无权访问，请运行 `docker login ghcr.io`，输入有包读取权限的 GitHub 用户名，并在密码提示处输入带 `read:packages` 的 classic PAT。公开包可匿名拉取。

`latest` 指向通过双架构检查并被提升的主分支镜像；`sha-<完整提交 SHA>` 可按提交选择版本。需要固定到完全相同的镜像时，使用 `ghcr.io/coolqoo/ai1panel@sha256:<摘要>`。

### 本地源码构建（Compose）

```bash
docker compose up -d --build
# 打开 http://<宿主机>:3000 ，首次访问会引导创建管理员
```

数据（`ai1panel.db` 与 `.master.key`）保存在 `./data`，**两者需要一起备份**：丢失 `.master.key` 后已保存的 API 密钥无法解密。也可以通过 `APP_MASTER_KEY`（64 位十六进制）自行提供主密钥。

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3000` | 监听端口 |
| `DATA_DIR` | `/data` | 数据目录 |
| `APP_MASTER_KEY` | 自动生成 | 32 字节主密钥（hex 或 base64） |
| `POLL_INTERVAL_MS` | `20000` | 首页心跳探测间隔 |
| `SESSION_TTL_HOURS` | `168` | 登录会话有效期 |
| `COOKIE_SECURE` | `auto` | HTTPS 反向代理后建议设为 `true` |
| `TRUST_PROXY` | `false` | 位于反向代理后时设为 `true`，以记录真实客户端 IP |

## 接入一台 1Panel

1. 在 1Panel 中打开「面板设置 → API 接口」，启用并复制 API 密钥。
2. 在「IP 白名单」中加入 **ai1Panel 宿主机的出口 IP**（自托管的好处：出口 IP 固定，无需 `0.0.0.0/0`）。
3. 在 ai1Panel 首页「添加服务器」，填写面板地址（如 `https://203.0.113.10:28080`）与密钥，点击「测试连接」。
   - 使用自签名证书时打开「允许自签名证书」（仅对这台服务器生效）。
   - 签名方式保持「自动识别」即可。

## 为什么不是 Cloudflare Pages

调研结论（详见实施计划）：1Panel 不开放 CORS，浏览器无法携带 `1Panel-Token` 头，也无法为 WebSocket 终端附加认证头，因此必须有服务端代理层。Cloudflare Pages Functions / Workers 的 `fetch()` 禁止访问裸 IP、不能跳过证书校验、无法直达内网，且出口 IP 不固定，导致 1Panel 白名单基本只能全开。对裸 IP / 自签证书 / 内网节点而言，Docker 自托管是零妥协方案。

## 开发

需要 Node.js ≥ 22.13（内置 `node:sqlite`）。

```bash
npm install
npm run dev:mock     # 启动 3 个模拟 1Panel 节点（18001-18003），18009 用于演示离线
npm run dev          # API :3000 + Vite :5173（/api 与 WebSocket 自动代理）
npm test             # 单元 + 集成测试（含 SSE 日志与 WebSocket 终端桥接）
npm run typecheck
npm run build        # 产物：apps/web/dist + apps/server/dist/index.js
```

模拟节点的 API 密钥会打印在 `dev:mock` 输出中；其中 `sg-edge-02` 只接受旧版 MD5 签名，用于验证自动识别。

## 架构

```
packages/shared   前后端共享：zod 校验、1Panel DTO 类型、模块注册表、中文文案字典
apps/server       Hono + Node：认证/会话/TOTP、AES-GCM 凭据、心跳缓存、
                  /api/nodes/:id/<module> 代理、SSE 日志桥、WebSocket 终端桥、SQLite(Drizzle)
apps/web          React 19 + Vite + Tailwind v4 + Radix(shadcn 风格) + lucide + TanStack Query
```

- 新增 1Panel 模块：在 `packages/shared/src/modules/registry.ts` 启用模块 → `apps/server/src/routes/nodes/` 加路由 → `apps/web/src/pages/node/` 加页面。
- 前端设计规范见 [docs/FRONTEND_CONVENTIONS.md](docs/FRONTEND_CONVENTIONS.md)。

## 安全说明

- 会话 Cookie：`HttpOnly` + `SameSite=Lax`；所有写请求必须携带自定义头（CSRF 防护）；WebSocket 校验同源。
- 登录失败限流（每 IP 10 次 / 10 分钟）；两步验证支持一次性恢复码。
- API 密钥仅在服务端解密使用，接口只返回掩码；审计日志自动脱敏。
- 建议在 ai1Panel 前放置 HTTPS 反向代理，并设置 `COOKIE_SECURE=true`、`TRUST_PROXY=true`。
