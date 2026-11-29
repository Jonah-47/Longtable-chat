# 长桌 · Longtable (`Longtable-chat`)

一套跨时代的 **多主题 + 自由跨界** 实时圆桌对话 Web 应用（并附带心理学圆桌 Agent Skill）。

内置 **40 位心理学、哲学与文学人物**，采用 **方案 C（四大圆桌）** 形态：
- **心理学桌（10 人）**：弗洛伊德 ★、荣格 ★、阿德勒 ★、罗杰斯、弗兰克尔、弗洛姆、卡伦·霍妮、马斯洛、丹尼尔·卡尼曼、温尼科特
- **哲学桌（11 人）**：尼采 ★、萨特 ★、加缪 ★、叔本华、汉娜·阿伦特、波伏娃、维特根斯坦、罗素、苏格拉底、庄子、王阳明
- **文学桌（19 人）**：托尔斯泰 ★、泰戈尔 ★、陀思妥耶夫斯基 ★、卡夫卡、弗吉尼亚·伍尔夫、博尔赫斯、鲁迅、茨威格、海明威、马尔克斯、川端康成、太宰治、夏目漱石、海子、简·奥斯汀、毛姆、芥川龙之介、村上春树、石黑一雄
- **跨界圆桌**：打破学科与时代边界，从全库 40 人中自由混搭 2–5 位同席交锋（内置 5 组精选跨界组合，并支持输入 `@` 随时点名全库任意人物单轮入座）

> **模拟与安全声明**：本应用基于历史人物及在世作家的公开作品与思想进行 AI 模拟对话（在世作家如村上春树、石黑一雄亦非本人发言），仅用于思想交流与自我觉察，不替代专业心理治疗、医疗诊断或危机干预。内置统一三档安全分流：支持正常哲学与文学文本讨论，对含糊当下求助暂停角色并温和确认，对明确或混合自伤意图立即退出角色扮演并展示免费保密危机援助热线。

---

## 核心特性

- **Apple / iMessage 简约浅色默认风 + 维也纳暗色双主题**：毛玻璃顶栏、克制圆角气泡、无首屏闪烁，支持顶栏一键切换或侧栏「外观」分段切换并持久化。
- **38 位经核验真实历史/古典黑白肖像头像**：全部来自 Wikimedia Commons 经核验的公有领域（Public Domain / PDM / CC0）或知识共享（CC BY / CC BY-SA）原图，统一裁切为 192×192 中性黑白 WebP（单张 2–10 KB，支持 `immutable` 长缓存），详见 [docs/AVATAR_CREDITS.md](./docs/AVATAR_CREDITS.md)；暂无自由许可照片的温尼科特与海子统一采用极简徽章头像。
- **实时群聊节奏 + 历史人物风度**：默认 1 位主答 + 1 位同席短插话流式输出，随时可插话打断，点击引用条可跳回原话；拒绝 AI 模板腔与现代轻佻网感。
- **零外部数据库 + 公网安全护栏**：支持 Vercel Serverless (`api/*.ts`) + 静态前端 (`public/`) 一键部署；内置访问口令（`ACCESS_PASSWORD`）、突发限流、公网 SSRF + DNS 校验、纯内存 API Key 与 PWA「添加到主屏幕」。

---

## 目录结构

```text
├── data/
│   ├── rooms.json                          # 四张圆桌配置、开场话题、精选跨界组合与免责声明
│   └── masters.json                        # 40 位人物设定、代表作品、视角张力与头像署名
├── docs/AVATAR_CREDITS.md                  # 38 张头像逐图来源与许可协议记录
├── src/                                    # TypeScript 服务端、三档安全分流与圆桌编排引擎
├── api/                                    # Vercel Serverless 适配端点
├── public/                                 # 苹果简约浅色（默认）与维也纳暗色双主题前端 + 38 张 WebP 头像
├── skill/psych-masters-roundtable/         # 可安装心理学圆桌 Agent Skill（兼容 Antigravity 与 Codex）
└── tests/                                  # 自动化单元测试、安全三档测试、HTTP 与 Vercel 集成测试
```

---

## 本地启动与测试

```bash
npm install
npm run dev         # 启动本地服务 http://127.0.0.1:3210
npm run typecheck   # TypeScript 严格类型检查
npm run build       # 编译到 dist/
npm test            # 运行全部自动化测试
```

### 模型后端与 Vercel 环境变量

- **离线演示模式**：开箱即用，无需 API Key，支持全部 40 位人物的离线短句模拟。
- **Google Gemini API**：采用官方 `@google/genai` SDK（Interactions 流式 API），默认 `gemini-4-hydrogen`（遇瞬时 503 过载时自动首字前降级 `gemini-3.5-flash-lite`）。可配置 `.env.local` 或 Vercel 环境变量 `GEMINI_API_KEY`。
- **OpenAI 兼容接口**：支持 OpenAI、DeepSeek、OpenRouter 或本机 Ollama（公网环境自动启用 HTTPS + 公网 DNS SSRF 校验）。
- **访问口令**：公网分享时建议在 Vercel 设置 `ACCESS_PASSWORD`（仅在页面内存暂存，刷新即清空）。
