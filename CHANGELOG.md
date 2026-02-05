# Changelog

All notable changes to this project will be documented in this file.

## [0.2.3] - 2026-02-05

### Added

- 💬 **交互式对话** - `llmemory chat` 命令，直接与 LLM 对话
- 🧠 **自动记忆提取** - 对话中自动识别并保存：
  - 用户信息 → USER.md
  - 项目信息 → PROJECT.md
  - 重要事实 → MEMORY.md
- 📦 **上下文自动压缩** - 对话过长时自动总结，保持流畅
- 🔧 **推理服务配置** - `llmemory init` 支持配置推理服务
- 📊 **状态增强** - `/status` 显示 token 使用情况

### Fixed

- 修复 sqlite-vec 虚拟表插入冲突问题
- 修复记忆提取时的错误处理

## [0.2.0] - 2026-02-04

### Changed

- 📦 包名从 `openmemory` 更改为 `llmemory`（npm 名称冲突）
- 所有 CLI 命令从 `openmemory` 改为 `llmemory`
- 配置目录从 `~/.openmemory` 改为 `~/.llmemory`

## [0.1.0] - 2026-02-03

### Added

- 🎉 初始版本发布
- 🗂️ 基于 Markdown 文件的记忆存储系统
- 🔍 混合搜索引擎（向量 70% + BM25 30%）
- 💾 SQLite + sqlite-vec 本地向量数据库
- 🤖 Auto-Capture 自动记忆捕获
- 🔍 Auto-Recall 自动记忆召回
- 🔌 多嵌入服务支持
  - Ollama（本地推荐）
  - OpenAI
  - Gemini
  - vLLM（通过 OpenAI 兼容 API）
- 🖥️ CLI 命令行工具
  - `openmemory init` - 初始化工作区
  - `openmemory status` - 查看状态
  - `openmemory search` - 搜索记忆
  - `openmemory doctor` - 诊断问题
  - `openmemory index` - 重建索引
  - `openmemory serve` - 启动 HTTP API
- 🌐 HTTP API 服务
- 📝 工作区模板（MEMORY.md, USER.md, PROJECT.md）
- 📖 完整的设计文档和使用说明

### Technical

- TypeScript 5.9 + ESM 模块
- Node.js >= 20
- better-sqlite3 + sqlite-vec
- 动态向量维度支持（768/1024/1536/3072）

### Tested

- ✅ vLLM 推理服务集成（Qwen3-0.6B）
- ✅ vLLM 嵌入服务集成（Qwen3-Embedding-0.6B, 1024 维）
- ✅ 完整的集成测试通过
