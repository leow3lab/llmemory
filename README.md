# 🧠 llmemory

> 透明、本地优先的 LLM 记忆增强引擎

[![npm version](https://img.shields.io/npm/v/llmemory.svg)](https://www.npmjs.com/package/llmemory)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

llmemory 为本地部署的 LLM 提供**长期记忆能力**。使用纯 Markdown 文件存储记忆，支持向量语义搜索和 BM25 关键词搜索的混合检索。

## ✨ 特性

- 💬 **命令行对话** - `llmemory chat` 直接与 LLM 对话，自动记忆
- 🗂️ **记忆即文件** - 纯 Markdown 文件，可读、可编辑、可版本控制
- 🔍 **混合搜索** - 向量语义搜索 (70%) + BM25 关键词搜索 (30%)
- 🏠 **本地优先** - 零外部依赖，数据留在本地
- ⚡ **轻量高效** - SQLite + sqlite-vec，无需额外服务
- 🤖 **自动记忆** - 智能识别重要信息，自动保存到对应文件
- 🔌 **多服务支持** - Ollama、OpenAI、vLLM 等

---

## 📦 安装

```bash
npm install -g llmemory
```

---

## 🚀 快速开始

### 1. 初始化

```bash
llmemory init
```

交互式向导会引导你配置：
- **推理服务** - 用于对话（如 vLLM、Ollama）
- **Embedding 服务** - 用于语义搜索

### 2. 开始对话

```bash
llmemory chat
```

对话时会自动：
- 📝 保存对话到 `memory/YYYY-MM-DD.md`
- 🧠 提取重要信息保存到 `MEMORY.md`、`USER.md` 和 `PROJECT.md`
- 🔍 搜索相关历史记忆注入上下文
- 📦 上下文超长时自动压缩总结，保持对话流畅

### 3. 内置命令

在对话中输入：

| 命令 | 说明 |
|------|------|
| `/help` | 显示帮助 |
| `/search <query>` | 搜索记忆 |
| `/remember <fact>` | 手动保存到长期记忆 |
| `/summarize` | AI 总结本次对话 |
| `/user` | 查看用户信息 |
| `/project` | 查看项目信息 |
| `/memory` | 查看长期记忆 |
| `/status` | 显示状态 |
| `/clear` | 清除对话历史 |

---

## 📁 记忆结构

```
~/.llmemory/workspace/
├── MEMORY.md         # 长期记忆：重要决策、持久事实
├── USER.md           # 用户信息：姓名、偏好、习惯
├── PROJECT.md        # 项目上下文：当前工作信息
└── memory/           # 每日对话日志
    ├── 2026-02-01.md
    ├── 2026-02-02.md
    └── ...
```

---

## 🛠 CLI 命令

| 命令 | 说明 |
|------|------|
| `llmemory init` | 初始化工作区（引导向导） |
| `llmemory chat` | 交互式对话（带记忆） |
| `llmemory search <query>` | 搜索记忆 |
| `llmemory status` | 查看状态 |
| `llmemory doctor` | 诊断问题 |
| `llmemory index --full` | 重建索引 |
| `llmemory serve` | 启动 HTTP API |

---

## 🔧 配置

配置文件位于 `~/.llmemory/config.json`：

```json
{
  "workspace": "~/.llmemory/workspace",
  "inference": {
    "baseUrl": "http://localhost:8080/v1",
    "model": "Qwen3-0.6B",
    "maxTokens": 1024,
    "temperature": 0.7
  },
  "embedding": {
    "provider": "openai",
    "openai": {
      "apiKey": "no-key-needed",
      "model": "Qwen3-Embedding-0.6B",
      "baseUrl": "http://localhost:8081/v1"
    }
  },
  "search": {
    "maxResults": 6,
    "minScore": 0.35,
    "hybrid": {
      "vectorWeight": 0.7,
      "textWeight": 0.3
    }
  }
}
```

### 使用 Ollama

```json
{
  "embedding": {
    "provider": "ollama",
    "ollama": {
      "baseUrl": "http://localhost:11434",
      "model": "nomic-embed-text"
    }
  }
}
```

---

## 📚 编程接口

### 基础用法

```typescript
import { createOpenMemory } from 'llmemory';

const memory = await createOpenMemory();

// 搜索记忆
const results = await memory.search('用户偏好', { limit: 5 });

// 读取文件
const content = await memory.get('USER.md');

// 写入文件
await memory.write('PROJECT.md', '# 我的项目\n...');

// 追加内容
await memory.append('MEMORY.md', '\n- 新的记忆\n');

// 重建索引
await memory.reindex();

await memory.close();
```

### 与 LLM 集成

```typescript
import { createOpenMemory } from 'llmemory';

async function chatWithMemory(userInput: string): Promise<string> {
  const memory = await createOpenMemory();
  
  // 1. 检索相关记忆
  const memories = await memory.search(userInput, { limit: 5 });
  const context = memories
    .map(m => `[${m.path}] ${m.snippet}`)
    .join('\n---\n');

  // 2. 构建带记忆的提示词
  const systemPrompt = `你是用户的个人助手。以下是相关的历史记忆：

${context || '暂无相关记忆'}

基于这些背景知识回答问题。`;

  // 3. 调用 LLM
  const response = await fetch('http://localhost:8080/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'Qwen3-0.6B',
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userInput },
      ],
    }),
  });
  
  const data = await response.json();
  const reply = data.choices[0].message.content;

  // 4. 保存对话
  const today = new Date().toISOString().split('T')[0];
  await memory.append(`memory/${today}.md`, `
**用户**: ${userInput}
**助手**: ${reply}
---
`);

  await memory.close();
  return reply;
}
```

---

## 🌐 HTTP API

启动 API 服务：

```bash
llmemory serve --port 8787
```

### 接口

```bash
# 搜索记忆
curl -X POST http://localhost:8787/search \
  -H "Content-Type: application/json" \
  -d '{"query": "用户偏好", "limit": 5}'

# 读取文件
curl "http://localhost:8787/get?path=MEMORY.md"

# 追加内容
curl -X POST http://localhost:8787/append \
  -H "Content-Type: application/json" \
  -d '{"path": "MEMORY.md", "content": "\n- 新的记忆\n"}'

# 写入文件
curl -X POST http://localhost:8787/write \
  -H "Content-Type: application/json" \
  -d '{"path": "PROJECT.md", "content": "# 项目信息"}'

# 重建索引
curl -X POST http://localhost:8787/reindex
```

---

## 🔗 兼容的服务

### Embedding 服务

| 服务 | 配置 |
|------|------|
| **Ollama** | `provider: 'ollama'` |
| **OpenAI** | `provider: 'openai'` |
| **vLLM** | `provider: 'openai'` + 自定义 `baseUrl` |
| **Gemini** | `provider: 'gemini'` |

### 推理服务

llmemory 可与任何兼容 OpenAI API 的推理服务集成：

| 服务 | API 地址 |
|------|----------|
| **vLLM** | `http://localhost:8000/v1` |
| **Ollama** | `http://localhost:11434/v1` |
| **LocalAI** | `http://localhost:8080/v1` |
| **LM Studio** | `http://localhost:1234/v1` |

---

## 📂 项目结构

```
llmemory/
├── src/
│   ├── index.ts              # 统一入口
│   ├── client.ts             # HTTP 客户端
│   ├── core/                 # 核心模块
│   │   ├── engine.ts         # OpenMemory 引擎
│   │   ├── config.ts         # 配置管理
│   │   └── workspace.ts      # 工作区管理
│   ├── storage/              # 存储层
│   ├── processing/           # 处理层
│   ├── embedding/            # Embedding 模块
│   ├── search/               # 搜索模块
│   ├── memory/               # 自动记忆系统
│   ├── api/                  # HTTP API
│   └── cli/                  # CLI 命令
├── examples/                 # 集成示例
├── templates/                # 引导文件模板
├── test/                     # 测试文件
└── package.json
```

---

## 📝 License

MIT
