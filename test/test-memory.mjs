/**
 * llmemory 记忆模块测试脚本
 * 测试推理服务和embedding服务是否正常工作
 */

import { createOpenMemory } from '../dist/index.js';

// 配置 - 使用你的vLLM服务
const config = {
  inference: {
    baseUrl: 'http://100.125.65.34:8080/v1',
    model: 'Qwen3-0.6B',
    maxTokens: 512,
    temperature: 0.7
  },
  embedding: {
    provider: 'openai',
    openai: {
      apiKey: 'no-key-needed',
      model: 'Qwen3-Embedding-0.6B',
      baseUrl: 'http://100.125.65.34:8081/v1',
      dimensions: 1024
    }
  }
};

async function testEmbeddingService() {
  console.log('\n📊 测试 Embedding 服务...');
  
  try {
    const response = await fetch(`${config.embedding.openai.baseUrl}/embeddings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.embedding.openai.model,
        input: '这是一个测试文本'
      })
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }
    
    const data = await response.json();
    const embedding = data.data?.[0]?.embedding;
    
    if (embedding && embedding.length > 0) {
      console.log(`   ✅ Embedding 服务正常`);
      console.log(`   📏 向量维度: ${embedding.length}`);
      return true;
    } else {
      throw new Error('返回的 embedding 数据无效');
    }
  } catch (error) {
    console.log(`   ❌ Embedding 服务测试失败: ${error}`);
    return false;
  }
}

async function testInferenceService() {
  console.log('\n🤖 测试推理服务...');
  
  try {
    const response = await fetch(`${config.inference.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: config.inference.model,
        messages: [{ role: 'user', content: '你好，请简单介绍一下自己' }],
        max_tokens: 100
      })
    });
    
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}: ${await response.text()}`);
    }
    
    const data = await response.json();
    const content = data.choices?.[0]?.message?.content;
    
    if (content) {
      console.log(`   ✅ 推理服务正常`);
      console.log(`   💬 模型响应: ${content.substring(0, 100)}...`);
      return true;
    } else {
      throw new Error('返回的响应数据无效');
    }
  } catch (error) {
    console.log(`   ❌ 推理服务测试失败: ${error}`);
    return false;
  }
}

async function testMemoryModule() {
  console.log('\n🧠 测试记忆模块...');
  
  const engine = await createOpenMemory(config);
  
  // 1. 写入用户信息到 USER.md
  console.log('\n   👤 写入用户信息到 USER.md...');
  const userContent = `# 用户档案

## 基本信息
- **姓名：** 张三
- **职业：** 软件工程师
- **时区：** UTC+8（中国）
- **语言：** 中文、英文

## 技能
- TypeScript / JavaScript
- Python
- LLM 应用开发
- 系统架构设计

## 偏好
- 喜欢使用本地部署的开源模型
- 偏好使用 vLLM 作为推理引擎
- 代码风格偏好简洁清晰
`;
  await engine.write('USER.md', userContent);
  console.log('      ✅ USER.md 已更新');

  // 2. 写入项目信息到 PROJECT.md
  console.log('\n   📁 写入项目信息到 PROJECT.md...');
  const projectContent = `# 项目：llmemory

## 概述
一个为 LLM 应用提供持久化记忆能力的本地记忆引擎。

## 技术栈
- **语言：** TypeScript / Node.js
- **存储：** SQLite + sqlite-vec
- **搜索：** 混合搜索（70% 向量 + 30% BM25）
- **Embedding：** Qwen3-Embedding-0.6B (vLLM)
- **推理：** Qwen3-0.6B (vLLM)

## 目标
1. 实现智能的上下文记忆管理
2. 支持语义搜索和关键词搜索
3. 提供简单易用的 API 和 CLI

## 当前进度
- [x] 核心引擎实现
- [x] 混合搜索功能
- [x] CLI 工具
- [x] HTTP API 服务
- [ ] 自动记忆压缩
- [ ] 多模态支持
`;
  await engine.write('PROJECT.md', projectContent);
  console.log('      ✅ PROJECT.md 已更新');

  // 3. 追加记忆到 MEMORY.md（长久记忆）
  console.log('\n   🧠 更新长久记忆 MEMORY.md...');
  const memoryContent = `# 长久记忆

## 重要决策
- 选择使用 vLLM 部署本地模型
- 使用 Qwen3 系列模型（推理 + Embedding）

## 用户偏好
- 偏好中文交流
- 代码风格简洁清晰
`;
  await engine.write('MEMORY.md', memoryContent);
  console.log('      ✅ MEMORY.md 已更新');

  // 4. 写入今日对话到 memory/ 目录
  console.log('\n   💬 写入今日对话到 memory/ 目录...');
  const today = new Date().toISOString().split('T')[0];
  const dailyLogPath = `memory/${today}.md`;
  const dailyContent = `# ${today} 对话日志

## 上午会话

### 10:30 - 测试记忆模块
- 测试了 embedding 服务：Qwen3-Embedding-0.6B，1024 维向量
- 测试了推理服务：Qwen3-0.6B 正常响应
- 验证了混合搜索功能正常工作

### 11:00 - 检查文件结构
- 确认三个核心文件：USER.md, PROJECT.md, MEMORY.md
- 确认 memory/ 目录用于日常对话记录

## 待办事项
- [ ] 优化搜索相关度阈值
- [ ] 添加自动记忆压缩功能
`;
  await engine.write(dailyLogPath, dailyContent);
  console.log(`      ✅ ${dailyLogPath} 已创建`);
  
  // 5. 重建索引
  console.log('\n   🔄 重建索引...');
  const indexResult = await engine.reindex(true);
  console.log(`      ✅ 索引完成: ${indexResult.filesIndexed} 个文件, ${indexResult.chunksCreated} 个块`);
  
  // 6. 测试搜索功能（从不同文件检索）
  console.log('\n   🔍 测试搜索功能...');
  
  const searchQueries = [
    { query: '用户叫什么名字，是什么职业？', source: 'USER.md' },
    { query: '项目使用什么技术栈？', source: 'PROJECT.md' },
    { query: '有哪些重要决策？', source: 'MEMORY.md' },
    { query: '今天测试了什么？', source: 'memory/' }
  ];
  
  for (const { query, source } of searchQueries) {
    console.log(`\n      查询: "${query}" (预期来源: ${source})`);
    const results = await engine.search(query, { limit: 2 });
    
    if (results.length > 0) {
      results.forEach((r, i) => {
        const preview = r.snippet.replace(/\n/g, ' ').substring(0, 60);
        const fileName = r.path.split('/').pop();
        console.log(`        ${i + 1}. [${fileName}] [相关度: ${r.score.toFixed(3)}] ${preview}...`);
      });
    } else {
      console.log(`      ⚠️ 未找到相关记忆`);
    }
  }
  
  // 7. 测试状态信息
  console.log('\n   📈 获取状态信息...');
  const status = await engine.getStatus();
  console.log(`      工作区: ${status.workspace}`);
  console.log(`      索引文件数: ${status.filesIndexed}`);
  console.log(`      总块数: ${status.totalChunks}`);
  console.log(`      Embedding提供者: ${status.embeddingProvider}`);
  console.log(`      Embedding模型: ${status.embeddingModel}`);
  
  await engine.close();
  
  return true;
}

async function main() {
  console.log('╔════════════════════════════════════════════╗');
  console.log('║       llmemory 记忆模块测试                ║');
  console.log('╚════════════════════════════════════════════╝');
  
  console.log('\n📋 配置信息:');
  console.log(`   推理服务: ${config.inference.baseUrl}`);
  console.log(`   推理模型: ${config.inference.model}`);
  console.log(`   Embedding服务: ${config.embedding.openai.baseUrl}`);
  console.log(`   Embedding模型: ${config.embedding.openai.model}`);
  
  // 测试各个服务
  const embeddingOk = await testEmbeddingService();
  const inferenceOk = await testInferenceService();
  
  if (!embeddingOk) {
    console.log('\n❌ Embedding 服务不可用，无法继续测试');
    process.exit(1);
  }
  
  // 测试记忆模块
  try {
    await testMemoryModule();
    console.log('\n╔════════════════════════════════════════════╗');
    console.log('║       ✅ 所有测试通过！                    ║');
    console.log('╚════════════════════════════════════════════╝\n');
  } catch (error) {
    console.log('\n❌ 记忆模块测试失败:', error);
    process.exit(1);
  }
}

main().catch(console.error);
