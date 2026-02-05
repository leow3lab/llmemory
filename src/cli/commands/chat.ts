import * as readline from 'node:readline';
import { createOpenMemory, OpenMemory } from '../../core/engine.js';
import { loadConfig, OpenMemoryConfig } from '../../core/config.js';

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

// 上下文窗口配置
const CONTEXT_CONFIG = {
  maxTokens: 4096,        // 最大上下文 token 数
  reservedTokens: 1024,   // 为响应预留的 token
  summaryThreshold: 0.8,  // 达到 80% 时触发压缩
};

/**
 * 估算文本的 token 数量（粗略估算）
 */
function estimateTokens(text: string): number {
  // 中文大约 1.5 字符/token，英文大约 4 字符/token
  const chineseCount = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const otherCount = text.length - chineseCount;
  return Math.ceil(chineseCount * 0.7 + otherCount / 4);
}

/**
 * 估算消息列表的总 token 数
 */
function estimateMessagesTokens(messages: ChatMessage[]): number {
  return messages.reduce((sum, m) => sum + estimateTokens(m.content) + 4, 0); // +4 for role overhead
}

/**
 * chat 命令 - 交互式对话（带记忆）
 */
export async function chatCommand(options: { context?: number }): Promise<void> {
  console.log('\n🧠 llmemory chat');
  console.log('══════════════════════════════════════════');
  console.log('  交互式对话 · 自动记忆 · 上下文召回');
  console.log('══════════════════════════════════════════\n');

  // 加载配置
  const config = await loadConfig();
  
  if (!config.inference?.baseUrl) {
    console.log('❌ 未配置推理服务');
    console.log('   请运行 llmemory init 配置推理服务\n');
    process.exit(1);
  }

  // 初始化记忆引擎
  let memory: OpenMemory;
  try {
    memory = await createOpenMemory();
    console.log('✓ 记忆引擎已加载');
  } catch (error) {
    console.log(`❌ 初始化失败: ${error}`);
    process.exit(1);
  }

  const contextCount = options.context ?? 5;
  console.log(`✓ 上下文召回数量: ${contextCount}`);
  console.log(`✓ 推理服务: ${config.inference.baseUrl}`);
  console.log(`✓ 模型: ${config.inference.model}\n`);
  
  console.log('输入消息开始对话，输入 /help 查看命令，Ctrl+C 退出\n');
  console.log('─'.repeat(50));

  // 对话历史和总结
  const history: ChatMessage[] = [];
  let conversationSummary = '';  // 被压缩的历史总结
  const today = new Date().toISOString().split('T')[0];
  const logPath = `memory/${today}.md`;
  
  // 追加会话开始标记
  const sessionStart = `\n## 会话 - ${new Date().toLocaleTimeString('zh-CN')}\n\n`;
  await memory.append(logPath, sessionStart);

  // 创建 readline 接口
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  const prompt = () => {
    rl.question('\n👤 你: ', async (input) => {
      const trimmed = input.trim();
      
      if (!trimmed) {
        prompt();
        return;
      }

      // 处理命令
      if (trimmed.startsWith('/')) {
        await handleCommand(trimmed, memory, history, config);
        prompt();
        return;
      }

      try {
        // 1. 搜索相关记忆
        const memories = await memory.search(trimmed, { limit: contextCount });
        
        // 2. 构建系统提示（含记忆上下文和历史总结）
        const systemPrompt = buildSystemPrompt(memories, config, conversationSummary);
        
        // 3. 构建消息（使用智能历史管理）
        const messages: ChatMessage[] = [
          { role: 'system', content: systemPrompt },
          ...history,  // 使用完整历史（已经被压缩过）
          { role: 'user', content: trimmed }
        ];

        // 4. 调用推理服务
        process.stdout.write('\n🤖 助手: ');
        const response = await callInference(config, messages);
        console.log(response);

        // 5. 更新历史
        history.push({ role: 'user', content: trimmed });
        history.push({ role: 'assistant', content: response });

        // 6. 检查是否需要压缩上下文
        const currentTokens = estimateMessagesTokens(history);
        const threshold = CONTEXT_CONFIG.maxTokens * CONTEXT_CONFIG.summaryThreshold;
        
        if (currentTokens > threshold && history.length >= 4) {
          console.log(`\n⏳ 上下文接近限制 (${currentTokens}/${CONTEXT_CONFIG.maxTokens})，正在压缩...`);
          const compressed = await compressHistory(history, conversationSummary, memory, config);
          if (compressed) {
            conversationSummary = compressed.summary;
            // 保留最近2轮对话
            history.splice(0, history.length - 4);
            console.log(`✓ 已压缩上下文，保留最近 ${history.length / 2} 轮对话`);
          }
        }

        // 7. 保存到日志
        const logEntry = `**用户**: ${trimmed}\n\n**助手**: ${response}\n\n---\n`;
        await memory.append(logPath, logEntry);

        // 8. 后台自动提取记忆（不阻塞对话）
        extractAndSaveMemory(trimmed, response, memory, config).catch((err) => {
          console.log(`\n⚠️ 记忆提取异常: ${err}`);
        });

      } catch (error) {
        console.log(`\n❌ 错误: ${error}`);
      }

      prompt();
    });
  };

  // 处理退出
  rl.on('close', async () => {
    console.log('\n');
    
    // 如果有对话历史，退出前做最后一次总结
    if (history.length >= 2) {
      console.log('⏳ 正在保存对话记忆...');
      try {
        const compressed = await compressHistory(history, conversationSummary, memory, config);
        if (compressed) {
          console.log('✓ 对话总结已保存到 MEMORY.md');
        }
      } catch {
        // 忽略错误，确保正常退出
      }
    }
    
    console.log('👋 再见！对话已保存到 ' + logPath);
    await memory.close();
    process.exit(0);
  });

  // 开始对话
  prompt();
}

/**
 * 构建系统提示
 */
function buildSystemPrompt(
  memories: Array<{ snippet: string; path: string; score: number }>,
  config: OpenMemoryConfig,
  conversationSummary?: string
): string {
  let prompt = `你是一个有记忆能力的AI助手。你能记住与用户的历史对话和重要信息。

请用中文回答，保持简洁友好。不要输出思考过程（<think>标签）。`;

  // 添加之前对话的总结
  if (conversationSummary) {
    prompt += `\n\n## 之前对话总结\n\n${conversationSummary}`;
  }

  if (memories.length > 0) {
    prompt += '\n\n## 相关记忆\n\n以下是与当前对话相关的历史信息，请在回答时参考：\n';
    
    memories.forEach((m, i) => {
      const source = m.path.split('/').pop();
      prompt += `\n${i + 1}. [来源: ${source}]\n${m.snippet.trim()}\n`;
    });
  }

  return prompt;
}

/**
 * 压缩历史对话
 */
async function compressHistory(
  history: ChatMessage[],
  previousSummary: string,
  memory: OpenMemory,
  config: OpenMemoryConfig
): Promise<{ summary: string } | null> {
  if (!config.inference?.baseUrl) return null;

  // 选择需要压缩的对话（保留最近几轮）
  const toCompress = history.slice(0, -4);  // 压缩除最近2轮外的对话
  
  if (toCompress.length === 0) return null;

  const conversationText = toCompress
    .map(m => `${m.role === 'user' ? '用户' : '助手'}: ${m.content}`)
    .join('\n');

  const compressPrompt = `请将以下对话总结为简洁的摘要，保留关键信息：

${previousSummary ? `之前的总结：\n${previousSummary}\n\n新对话：\n` : ''}${conversationText}

要求：
1. 提取用户提到的个人信息（如姓名、职业、偏好）
2. 保留重要的决策和事实
3. 忽略无关的寒暄
4. 用2-5句话总结

只输出总结内容，不要其他解释。`;

  try {
    let result = await callInference(config, [{ role: 'user', content: compressPrompt }]);
    result = result.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    
    // 同时将重要信息保存到长期记忆
    const timestamp = new Date().toLocaleDateString('zh-CN');
    await memory.append('MEMORY.md', `\n## 对话总结 _(${timestamp})_\n${result}\n`);
    
    return { summary: result };
  } catch (err) {
    console.log(`⚠️ 压缩失败: ${err}`);
    return null;
  }
}

/**
 * 调用推理服务
 */
async function callInference(
  config: OpenMemoryConfig,
  messages: ChatMessage[]
): Promise<string> {
  const response = await fetch(`${config.inference!.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      ...(config.inference!.apiKey ? { 'Authorization': `Bearer ${config.inference!.apiKey}` } : {})
    },
    body: JSON.stringify({
      model: config.inference!.model,
      messages,
      max_tokens: config.inference!.maxTokens ?? 1024,
      temperature: config.inference!.temperature ?? 0.7,
    }),
  });

  if (!response.ok) {
    throw new Error(`推理服务错误: ${response.status} ${await response.text()}`);
  }

  const data = await response.json() as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  let content = data.choices?.[0]?.message?.content ?? '(无响应)';
  
  // 移除 <think> 标签内容
  content = content.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
  
  return content;
}

/**
 * 自动提取并保存记忆（后台运行）
 */
async function extractAndSaveMemory(
  userInput: string,
  assistantResponse: string,
  memory: OpenMemory,
  config: OpenMemoryConfig
): Promise<void> {
  // 只处理较长的有意义对话
  if (userInput.length < 10) {
    return;
  }

  // 检查推理服务配置
  if (!config.inference?.baseUrl) {
    return;
  }

  const extractPrompt = `从以下对话中提取需要记住的信息。

对话：
用户: ${userInput}
助手: ${assistantResponse}

提取规则：
- user_info: 用户个人信息（姓名、职业、喜好、习惯、健康状况）
- project_info: 项目信息（项目名称、技术栈、架构决策、团队信息）
- important_facts: 其他重要事实（长期有效的信息、决策、约定）

只输出 JSON，格式：{"user_info": [], "project_info": [], "important_facts": []}
如果某类没有信息，输出空数组。不要输出任何解释。`;

  try {
    let result = await callInference(config, [{ role: 'user', content: extractPrompt }]);
    
    // 移除 think 标签（Qwen3 特有）
    result = result.replace(/<think>[\s\S]*?<\/think>/g, '').trim();
    
    // 尝试解析 JSON
    const jsonMatch = result.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      return;  // 静默失败，不打扰用户
    }
    
    const extracted = JSON.parse(jsonMatch[0]) as {
      user_info?: string[];
      project_info?: string[];
      important_facts?: string[];
    };

    const timestamp = new Date().toLocaleDateString('zh-CN');
    let updated = false;

    // 保存用户信息到 USER.md
    if (extracted.user_info && extracted.user_info.length > 0) {
      const userUpdates = extracted.user_info
        .map(info => `- ${info} _(${timestamp})_`)
        .join('\n');
      await memory.append('USER.md', `\n${userUpdates}\n`);
      console.log(`\n💡 已记录用户信息: ${extracted.user_info.join(', ')}`);
      updated = true;
    }

    // 保存项目信息到 PROJECT.md
    if (extracted.project_info && extracted.project_info.length > 0) {
      const projectUpdates = extracted.project_info
        .map(info => `- ${info} _(${timestamp})_`)
        .join('\n');
      await memory.append('PROJECT.md', `\n${projectUpdates}\n`);
      console.log(`💡 已记录项目信息: ${extracted.project_info.join(', ')}`);
      updated = true;
    }

    // 保存重要事实到 MEMORY.md
    if (extracted.important_facts && extracted.important_facts.length > 0) {
      const memoryUpdates = extracted.important_facts
        .map(fact => `- ${fact} _(${timestamp})_`)
        .join('\n');
      await memory.append('MEMORY.md', `\n${memoryUpdates}\n`);
      console.log(`💡 已记录重要信息: ${extracted.important_facts.join(', ')}`);
      updated = true;
    }

    // 如果有更新，增量重建索引
    if (updated) {
      await memory.reindex(false);
    }
  } catch {
    // 静默失败，不打扰用户对话
  }
}

/**
 * 处理命令
 */
async function handleCommand(
  cmd: string,
  memory: OpenMemory,
  history: ChatMessage[],
  config: OpenMemoryConfig
): Promise<void> {
  const [command, ...args] = cmd.slice(1).split(' ');

  switch (command) {
    case 'help':
      console.log(`
📖 可用命令：
  /help            显示此帮助
  /search <query>  搜索记忆
  /status          显示状态
  /save <note>     保存笔记到每日日志
  /remember <fact> 保存重要信息到长期记忆 (MEMORY.md)
  /summarize       让AI总结本次对话的关键信息
  /clear           清除当前对话历史
  /user            查看用户信息
  /project         查看项目信息
  /memory          查看长期记忆
`);
      break;

    case 'search':
      const query = args.join(' ');
      if (!query) {
        console.log('用法: /search <查询内容>');
        return;
      }
      const results = await memory.search(query, { limit: 5 });
      if (results.length === 0) {
        console.log('未找到相关记忆');
      } else {
        console.log('\n🔍 搜索结果:\n');
        results.forEach((r, i) => {
          const source = r.path.split('/').pop();
          console.log(`${i + 1}. [${source}] 相关度: ${(r.score * 100).toFixed(0)}%`);
          console.log(`   ${r.snippet.replace(/\n/g, ' ').substring(0, 80)}...`);
        });
      }
      break;

    case 'status':
      const status = await memory.getStatus();
      const currentTokens = estimateMessagesTokens(history);
      const tokenPercent = ((currentTokens / CONTEXT_CONFIG.maxTokens) * 100).toFixed(1);
      console.log(`
📊 状态:
  工作区: ${status.workspace}
  索引块数: ${status.totalChunks}
  Embedding: ${status.embeddingModel}
  推理服务: ${config.inference?.baseUrl ?? '未配置'}
  当前对话轮次: ${history.length / 2}
  上下文使用: ${currentTokens}/${CONTEXT_CONFIG.maxTokens} tokens (${tokenPercent}%)
`);
      break;

    case 'save':
      const note = args.join(' ');
      if (!note) {
        console.log('用法: /save <笔记内容>');
        return;
      }
      const today = new Date().toISOString().split('T')[0];
      await memory.append(`memory/${today}.md`, `\n📝 **笔记**: ${note}\n`);
      console.log('✓ 笔记已保存到每日日志');
      break;

    case 'remember':
      const fact = args.join(' ');
      if (!fact) {
        console.log('用法: /remember <重要信息>');
        console.log('示例: /remember 用户偏好使用 vLLM 部署模型');
        return;
      }
      const timestamp = new Date().toLocaleDateString('zh-CN');
      await memory.append('MEMORY.md', `\n- ${fact} _(${timestamp})_\n`);
      console.log('✓ 已保存到长期记忆 (MEMORY.md)');
      // 重建索引以便立即可搜索
      await memory.reindex(false);
      break;

    case 'summarize':
      if (history.length === 0) {
        console.log('当前没有对话历史可总结');
        return;
      }
      console.log('正在分析对话...');
      try {
        const summaryPrompt = `请分析以下对话，提取出值得长期记住的关键信息（用户偏好、重要决策、关键事实等）。
只输出需要记住的要点，每行一条，以 "- " 开头。如果没有值得记住的信息，回复"无"。

对话内容：
${history.map(m => `${m.role === 'user' ? '用户' : '助手'}: ${m.content}`).join('\n')}`;

        const summaryMessages: ChatMessage[] = [
          { role: 'user', content: summaryPrompt }
        ];
        const summary = await callInference(config, summaryMessages);
        
        if (summary.trim() === '无' || summary.trim() === '') {
          console.log('本次对话没有需要长期记忆的重要信息');
        } else {
          console.log('\n📋 识别到的关键信息：\n' + summary);
          console.log('\n是否保存到长期记忆？使用 /remember <信息> 手动保存');
        }
      } catch (error) {
        console.log(`分析失败: ${error}`);
      }
      break;

    case 'clear':
      history.length = 0;
      console.log('✓ 对话历史已清除');
      break;

    case 'user':
      try {
        const userContent = await memory.get('USER.md');
        console.log('\n📋 用户信息:\n' + userContent.substring(0, 500));
      } catch {
        console.log('USER.md 不存在');
      }
      break;

    case 'project':
      try {
        const projectContent = await memory.get('PROJECT.md');
        console.log('\n📋 项目信息:\n' + projectContent.substring(0, 500));
      } catch {
        console.log('PROJECT.md 不存在');
      }
      break;

    case 'memory':
      try {
        const memoryContent = await memory.get('MEMORY.md');
        console.log('\n📋 长期记忆:\n' + memoryContent.substring(0, 500));
      } catch {
        console.log('MEMORY.md 不存在');
      }
      break;

    default:
      console.log(`未知命令: ${command}，输入 /help 查看帮助`);
  }
}
