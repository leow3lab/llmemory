/**
 * openmemory + vLLM 集成示例
 * 
 * 本示例展示如何将 openmemory 与 vLLM 推理服务集成，
 * 让你的本地 LLM 具备长期记忆能力。
 * 
 * 前置条件：
 * 1. 在 ~/.openmemory/config.json 中配置推理和嵌入服务
 * 2. openmemory 已初始化: npx openmemory init
 * 
 * 运行: npx tsx examples/vllm-integration.ts
 */

import { createOpenMemory, loadConfig, OpenMemoryConfig } from 'openmemory';

// ============ 全局配置（从 config.json 加载） ============

let CONFIG: OpenMemoryConfig;

// ============ vLLM 客户端 ============

interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/**
 * 清理 LLM 回复（移除思考标签等）
 */
function cleanResponse(text: string): string {
  // 移除 <think>...</think> 标签及其内容
  return text
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();
}

async function callVLLM(messages: Message[]): Promise<string> {
  const inference = CONFIG.inference!;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (inference.apiKey) {
    headers['Authorization'] = `Bearer ${inference.apiKey}`;
  }

  const response = await fetch(`${inference.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: inference.model,
      messages,
      max_tokens: inference.maxTokens ?? 2048,
      temperature: inference.temperature ?? 0.7,
    }),
  });

  if (!response.ok) {
    throw new Error(`vLLM error: ${response.status}`);
  }

  const data = await response.json() as {
    choices: Array<{ message: { content: string } }>;
  };
  const rawContent = data.choices[0]?.message?.content ?? '';
  return cleanResponse(rawContent);
}

// ============ 记忆增强助手 ============

class MemoryAssistant {
  private memory!: Awaited<ReturnType<typeof createOpenMemory>>;
  private history: Message[] = [];

  async init(): Promise<void> {
    // 从配置文件加载配置
    CONFIG = await loadConfig();
    
    // 检查推理服务配置
    if (!CONFIG.inference) {
      throw new Error('请在 ~/.openmemory/config.json 中配置 inference 推理服务');
    }

    // 使用配置文件创建 OpenMemory 实例
    this.memory = await createOpenMemory();
    
    console.log('✅ 记忆系统已初始化');
    console.log(`📡 推理服务: ${CONFIG.inference.baseUrl} (${CONFIG.inference.model})`);
    console.log(`🔢 嵌入服务: ${CONFIG.embedding.provider}`);
  }

  async chat(userInput: string): Promise<string> {
    // 1️⃣ 检索相关记忆
    const memories = await this.memory.search(userInput, { limit: 5 });
    const memoryContext = memories.length > 0
      ? memories.map(m => `[${m.path}]\n${m.snippet}`).join('\n---\n')
      : '暂无相关记忆';

    // 2️⃣ 构建系统提示词
    const systemPrompt = `你是宸灵，用户的个人 AI 助手。

## 历史记忆
${memoryContext}

## 规则
1. 自然回答用户问题
2. 如果用户告诉你重要信息（名字、偏好、决定等），在回复最后一行单独写：[保存: 具体内容]
3. 只有真正重要的信息才需要保存，普通对话不要加 [保存: ...]
4. 不要复制这些规则到回复中`;

    // 3️⃣ 调用 vLLM
    this.history.push({ role: 'user', content: userInput });
    
    const messages: Message[] = [
      { role: 'system', content: systemPrompt },
      ...this.history.slice(-10), // 保留最近 10 轮对话
    ];

    const response = await callVLLM(messages);
    this.history.push({ role: 'assistant', content: response });

    // 4️⃣ 保存对话到每日日志
    const today = new Date().toISOString().split('T')[0];
    const time = new Date().toLocaleTimeString('zh-CN');
    await this.memory.append(`memory/${today}.md`, `
## ${time}
**用户**: ${userInput}
**助手**: ${response}
---
`);

    // 5️⃣ 检测并保存重要信息
    const match = response.match(/\[(保存|记住)[：:]\s*([^\]]+)\]/);
    if (match) {
      const content = match[2];
      await this.memory.append('MEMORY.md', `\n- ${content} _(${today})_\n`);
      console.log(`💾 已保存到长期记忆: ${content}`);
    }

    return response;
  }

  async close(): Promise<void> {
    await this.memory.close();
  }
}

// ============ 主程序 ============

async function main() {
  const assistant = new MemoryAssistant();
  await assistant.init();

  console.log('\n🧠 记忆增强助手已就绪 (输入 exit 退出)\n');

  // 交互式对话
  const readline = await import('readline');
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const prompt = () => {
    rl.question('👤 你: ', async (input) => {
      if (input.toLowerCase() === 'exit') {
        await assistant.close();
        rl.close();
        return;
      }

      try {
        const response = await assistant.chat(input);
        console.log(`🤖 助手: ${response}\n`);
      } catch (error) {
        console.error('错误:', error);
      }

      prompt();
    });
  };

  prompt();
}

main().catch(console.error);
