# 维也纳圆桌 · 心理学大师多人沙龙 (`psych-masters-chat`)

一套同时包含 **本地 Web 多人聊天应用** 与 **可安装 Agent Skill** 的心理学大师多视角圆桌对话工具。

默认由 **弗洛伊德**、**荣格**、**阿德勒** 三位经典深度心理学大师同席对谈，并可随时邀请 **卡尔·罗杰斯**、**维克多·弗兰克尔** 入座，支持圆桌交锋、平行齐答、`@大师名` 单点追问与大师互相辩论。

> **非临床声明**：本工具基于历史心理学家的公开理论构建，仅用于思想对话与自我觉察探索，不构成临床心理诊断、医疗建议或危机干预。如检测到自伤/轻生危机信号，系统会自动暂停角色扮演并展示专业援助热线。

---

## 目录结构

```text
psych-masters-chat/
├── data/masters.json                       # 5 位心理学大师统一设定数据源
├── src/                                    # TypeScript 服务端与圆桌编排引擎
│   ├── server.ts                           # 零框架依赖 HTTP 服务（默认仅监听 127.0.0.1）
│   ├── roundtable.ts                       # 圆桌交锋 / 平行齐答 / 辩论编排
│   ├── personas.ts                         # @点名解析与角色系统提示词构建
│   ├── providers.ts                        # Gemini (@google/genai) & OpenAI 兼容接口适配
│   ├── demoEngine.ts                       # 内置主题感知离线演示与交锋引擎
│   └── safety.ts                           # 心理危机语言拦截与援助信息
├── public/                                 # 维也纳沙龙暗色调前端（响应式 + 无障碍）
├── skill/psych-masters-roundtable/         # 可安装 Agent Skill（兼容 Antigravity 与 Codex）
│   ├── SKILL.md
│   ├── references/masters-profiles.md
│   └── scripts/install-skill.sh
└── tests/                                  # 自动化单元测试与 HTTP 集成测试
```

---

## 一、快速启动 Web 聊天工具

```bash
cd "/Users/mr.tree/Desktop/AI agent/psych-masters-chat"
npm install
npm run dev
```

启动后在浏览器访问：`http://127.0.0.1:3210`

### 三种模型后端

1. **离线演示模式（默认，开箱即用）**：无需任何 API Key，内置针对常见心理学议题（拖延、梦境、亲密关系、焦虑、职业意义、自卑、愤怒等）的 5 大师差异化回应与互相交锋逻辑。
2. **Google Gemini API**：采用官方最新 `@google/genai` SDK（Interactions API），默认模型 `gemini-3.5-flash-lite`（针对多人串行圆桌的低延迟响应；设置中也可切换 `gemini-4-hydrogen` / `gemini-4-argon`）。可在右上角「模型设置」填入 Key（仅保存在当前页面内存，刷新/关闭即清除），或复制 `.env.example` 为 `.env.local` 配置 `GEMINI_API_KEY`。
3. **OpenAI 兼容接口**：支持 OpenAI、DeepSeek、OpenRouter 或本机 Ollama / LM Studio（如 `http://127.0.0.1:11434/v1`）。

### 核心功能

- **多大师自由编排**：左侧栏勾选上场阵容（默认弗洛伊德 + 荣格 + 阿德勒，可选加入罗杰斯、弗兰克尔），点击 `ⓘ` 查看核心概念与标志性追问。
- **两种同屏模式**：
  - **圆桌交锋**：大师依次发言，后位直接回应或反驳前位观点，并在卡片右上角标注「回应 XXX」。
  - **平行齐答**：所有在席大师并行独立回应。
- **单点点名**：输入 `@弗洛伊德`、`@荣格`、`@Freud` 或点击输入框上方快捷点名标签，可指定单个或多个大师回应。
- **继续交锋按钮**：点击「⚡ 让在席大师继续交锋一轮」，即可看在席大师围绕当前话题直接展开思想辩论。
- **本地会话与导出**：自动保存在浏览器 `localStorage`，支持多会话切换、删除与一键导出 Markdown 记录。

---

## 二、安装与使用 Agent Skill

运行内置的非破坏性安装脚本（如目标目录已存在会自动备份为 `.bak.<时间戳>`）：

```bash
npm run install-skill
```

安装完成后，在 Antigravity 或 Codex 的任意对话中直接说：

- 「帮我开一场弗洛伊德、荣格、阿德勒的心理圆桌，聊聊我最近总是拖延和内耗」
- 「@罗杰斯 @弗兰克尔 聊聊我对现在工作失去意义感」
- 「让他们围绕刚才的分歧继续交锋一轮」

---

## 三、Vercel 部署与手机分享（方案 3B）

本项目已原生适配 **Vercel 无框架 Node Serverless + 静态前端（`public/` + `api/` + `vercel.json`）**，并内置移动端 PWA「添加到主屏幕」配置与公网安全护栏：

### 部署步骤（由你确认后再推送/绑定）

1. **推送代码到独立 GitHub 仓库**（建议把 `psych-masters-chat/` 单独作为一个仓库，或导入仓库时在 Vercel 将 **Root Directory** 设为 `psych-masters-chat`）。
2. **在 Vercel 新建项目并导入仓库**：
   - Framework Preset 保持 `Other`（[vercel.json](./vercel.json) 已声明 `"framework": null`、`"outputDirectory": "public"`，并配置了 `api/*.ts` 的 60 秒超时与 `data/masters.json` 打包）。
3. **按需配置 Vercel Environment Variables**：
   - `ACCESS_PASSWORD`（**强烈建议在公开链接分享前设置**）：设置访问口令后，只有拿到口令的朋友才能发起对话/交锋；未填口令时界面会自动显示「🔐 沙龙访问口令」输入框（仅存内存）。
   - `GEMINI_API_KEY` / `OPENAI_API_KEY`（可选）：如果不配服务端 Key，访客仍可使用离线演示模式，或在右上角「模型设置」填入自己的 Key。
   - `RATE_LIMIT_MAX`（默认 `20`）与 `RATE_LIMIT_WINDOW_MS`（默认 `60000`）：单 IP 突发限流（作用于鉴权之前，可同步拦截口令爆破）。
     > 说明：零外部依赖设计下，Vercel Serverless 限流为单暖实例内存计数（突发防护，不等同于全局精确配额）；如需全站严格限流，建议叠加 Vercel Firewall / WAF Rate Limiting，或配合 `ACCESS_PASSWORD` 使用。若在非 Vercel 自建反向代理后部署，仅在可信代理剥离并重写转发头的前提下设置 `TRUST_PROXY=1`。
4. **公网 SSRF 自动收紧**：在 Vercel（`VERCEL=1`）或 `PUBLIC_MODE=1` 环境下，OpenAI 兼容接口会强制要求 `https://`，拒绝内嵌凭据/查询参数/混淆数字 IP，并在发起连接前通过 DNS 解析校验确保所有目标 IP 均为公网地址；另可配置 `OPENAI_ALLOWED_HOSTS`（逗号分隔域名白名单）做更严格锁定。
5. **手机像 App 一样打开**：已内置 `manifest.webmanifest`、180×180 `apple-touch-icon.png` 及 192/512 PNG 图标；在 iPhone Safari / Android Chrome 打开你的 Vercel HTTPS 网址 → 点击分享/菜单 → **添加到主屏幕**，即可获得独立全屏体验。

---

## 四、构建与测试

```bash
npm run typecheck   # TypeScript 严格类型检查
npm run build       # 编译到 dist/
npm test            # 运行全部单元测试、安全测试、HTTP 集成测试与 Skill 校验
```
