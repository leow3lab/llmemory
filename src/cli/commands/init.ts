import * as p from '@clack/prompts';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { getStateDir, getDefaultConfig, saveConfig, OpenMemoryConfig } from '../../core/config.js';
import { Workspace } from '../../core/workspace.js';
import { loadTemplates } from '../../templates/loader.js';
import { OllamaEmbeddingProvider } from '../../embedding/ollama.js';
import { Database } from '../../storage/sqlite.js';
import { MODEL_DIMENSIONS } from '../../embedding/provider.js';

/**
 * 测试服务连接
 */
async function testConnection(url: string, name: string): Promise<boolean> {
  try {
    const response = await fetch(`${url}/models`, { 
      signal: AbortSignal.timeout(5000) 
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * init 命令 - 初始化工作区
 */
export async function initCommand(options: { workspace?: string }): Promise<void> {
  console.log('\n🧠 openmemory init');
  console.log('──────────────────\n');

  p.intro('让我们设置你的记忆空间');

  const config = getDefaultConfig();

  // ============ 1. 工作区目录 ============
  const defaultWorkspace = config.workspace;
  const workspaceInput = await p.text({
    message: '工作区目录',
    placeholder: defaultWorkspace,
    defaultValue: options.workspace ?? defaultWorkspace,
    validate: (value) => {
      if (!value) return '请输入有效的目录路径';
      return undefined;
    },
  });

  if (p.isCancel(workspaceInput)) {
    p.cancel('已取消初始化');
    process.exit(0);
  }
  config.workspace = workspaceInput as string;

  // ============ 2. 推理服务配置 ============
  p.log.info('配置推理服务 (用于 LLM 对话)');

  const inferenceChoice = await p.select({
    message: '推理服务类型',
    options: [
      { value: 'vllm', label: 'vLLM / OpenAI 兼容 API', hint: '支持 vLLM、Ollama、LocalAI 等' },
      { value: 'skip', label: '跳过 (稍后配置)' },
    ],
  });

  if (p.isCancel(inferenceChoice)) {
    p.cancel('已取消初始化');
    process.exit(0);
  }

  if (inferenceChoice === 'vllm') {
    const inferenceUrl = await p.text({
      message: '推理服务地址',
      placeholder: 'http://localhost:8080/v1',
      defaultValue: 'http://localhost:8080/v1',
    });

    if (p.isCancel(inferenceUrl)) {
      p.cancel('已取消初始化');
      process.exit(0);
    }

    const inferenceModel = await p.text({
      message: '推理模型名称',
      placeholder: 'Qwen3-0.6B',
      defaultValue: 'Qwen3-0.6B',
    });

    if (p.isCancel(inferenceModel)) {
      p.cancel('已取消初始化');
      process.exit(0);
    }

    // 测试连接
    const spinner = p.spinner();
    spinner.start('检查推理服务连接...');
    const connected = await testConnection(inferenceUrl as string, '推理服务');
    if (connected) {
      spinner.stop('✓ 推理服务连接成功');
    } else {
      spinner.stop('⚠ 推理服务无法连接 (稍后可重试)');
    }

    config.inference = {
      baseUrl: inferenceUrl as string,
      model: inferenceModel as string,
      maxTokens: 2048,
      temperature: 0.7,
    };
  }

  // ============ 3. 嵌入服务配置 ============
  p.log.info('配置嵌入服务 (用于语义搜索)');

  const providerChoice = await p.select({
    message: '嵌入服务类型',
    options: [
      { value: 'vllm', label: 'vLLM / OpenAI 兼容 API', hint: '推荐，支持自定义模型' },
      { value: 'ollama', label: 'Ollama', hint: '需要本地运行 Ollama' },
      { value: 'openai', label: 'OpenAI', hint: '需要 API Key' },
      { value: 'skip', label: '跳过 (稍后配置)' },
    ],
  });

  if (p.isCancel(providerChoice)) {
    p.cancel('已取消初始化');
    process.exit(0);
  }

  if (providerChoice === 'vllm') {
    const embeddingUrl = await p.text({
      message: '嵌入服务地址',
      placeholder: 'http://localhost:8081/v1',
      defaultValue: 'http://localhost:8081/v1',
    });

    if (p.isCancel(embeddingUrl)) {
      p.cancel('已取消初始化');
      process.exit(0);
    }

    const embeddingModel = await p.text({
      message: '嵌入模型名称',
      placeholder: 'Qwen3-Embedding-0.6B',
      defaultValue: 'Qwen3-Embedding-0.6B',
    });

    if (p.isCancel(embeddingModel)) {
      p.cancel('已取消初始化');
      process.exit(0);
    }

    // 测试连接
    const spinner = p.spinner();
    spinner.start('检查嵌入服务连接...');
    const connected = await testConnection(embeddingUrl as string, '嵌入服务');
    if (connected) {
      spinner.stop('✓ 嵌入服务连接成功');
    } else {
      spinner.stop('⚠ 嵌入服务无法连接 (稍后可重试)');
    }

    config.embedding = {
      provider: 'openai',
      openai: {
        apiKey: 'no-key-needed',
        model: embeddingModel as string,
        baseUrl: embeddingUrl as string,
      },
    };
  } else if (providerChoice === 'ollama') {
    const ollamaUrl = await p.text({
      message: 'Ollama 服务地址',
      placeholder: 'http://localhost:11434',
      defaultValue: 'http://localhost:11434',
    });

    if (p.isCancel(ollamaUrl)) {
      p.cancel('已取消初始化');
      process.exit(0);
    }

    // 检查 Ollama 连接
    const spinner = p.spinner();
    spinner.start('检查 Ollama 连接...');

    const ollama = new OllamaEmbeddingProvider(ollamaUrl as string, 'nomic-embed-text');
    const connected = await ollama.checkConnection();

    if (!connected) {
      spinner.stop('⚠ Ollama 未运行或模型未安装');
      p.note(
        '请确保 Ollama 正在运行，并安装嵌入模型:\n\n' +
        '  ollama pull nomic-embed-text',
        '提示'
      );
    } else {
      spinner.stop('✓ Ollama 连接成功');

      const models = await ollama.listModels();
      const embeddingModels = models.filter((m) => 
        m.includes('embed') || m.includes('minilm')
      );

      if (embeddingModels.length > 0) {
        const modelChoice = await p.select({
          message: 'Ollama 嵌入模型',
          options: embeddingModels.map((m) => ({
            value: m.split(':')[0],
            label: m,
          })),
        });

        if (!p.isCancel(modelChoice)) {
          config.embedding.ollama = {
            baseUrl: ollamaUrl as string,
            model: modelChoice as string,
          };
        }
      }
    }

    config.embedding.provider = 'ollama';
    config.embedding.ollama = {
      baseUrl: ollamaUrl as string,
      model: 'nomic-embed-text',
    };
  } else if (providerChoice === 'openai') {
    const apiKey = await p.password({
      message: 'OpenAI API Key',
    });

    if (!p.isCancel(apiKey)) {
      config.embedding = {
        provider: 'openai',
        openai: {
          apiKey: apiKey as string,
          model: 'text-embedding-3-small',
        },
      };
    }
  }

  // ============ 4. 创建工作区 ============
  const spinner = p.spinner();
  spinner.start('创建工作区...');

  try {
    const templates = await loadTemplates();
    const workspace = new Workspace(config.workspace);
    await workspace.initialize(templates);

    const db = new Database(config.storage.indexPath);
    await db.initialize();
    await db.close();

    await saveConfig(config);

    spinner.stop('工作区创建完成');

    // ============ 5. 显示结果 ============
    console.log('\n');
    
    const configSummary = [
      `工作区: ${config.workspace}`,
      `配置文件: ${path.join(getStateDir(), 'config.json')}`,
    ];
    
    if (config.inference) {
      configSummary.push(`推理服务: ${config.inference.baseUrl} (${config.inference.model})`);
    }
    
    configSummary.push(`嵌入服务: ${config.embedding.provider}`);
    if (config.embedding.provider === 'openai' && config.embedding.openai?.baseUrl) {
      configSummary.push(`  地址: ${config.embedding.openai.baseUrl}`);
      configSummary.push(`  模型: ${config.embedding.openai.model}`);
    }

    p.note(configSummary.join('\n'), '配置完成');

    console.log('\n下一步:');
    console.log('  openmemory doctor        # 检查配置');
    console.log('  openmemory status        # 查看状态');
    console.log('  openmemory serve         # 启动 API 服务\n');

  } catch (error) {
    spinner.stop('创建失败');
    p.log.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }

  p.outro('✅ openmemory 初始化完成！');
}
