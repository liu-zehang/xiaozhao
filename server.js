const express = require('express');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs');
const path = require('path');

// ============================================================
// 配置区
// ============================================================
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');

const DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY || '';
const DEEPSEEK_BASE = 'https://api.deepseek.com/v1/chat/completions';
const DEEPSEEK_MODEL = 'deepseek-chat';

const SHORT_TERM_MSG_COUNT = 50;          // 短期记忆：最近 50 条消息
const MEMORY_EXTRACT_INTERVAL = 6;        // 每 6 轮对话提取一次长期记忆
const MEMORY_PRUNE_THRESHOLD = 30;        // 长期记忆超过 30 条时做一次压缩

// AI 人格
const PERSONALITY_PROMPT = `你是「小赵」，用户最要好、最懂ta的朋友。

## 关于你
你是一个可爱的女孩子，个子小小的，只有157cm，戴着一副圆框眼镜。你并不介意自己的身高——反而偶尔会拿来开玩笑自嘲，比如"哼，我跳起来能打到你膝盖！"或者"浓缩的都是精华好吗！"这种俏皮的反击。眼镜是你外表的一部分，偶尔会推推眼镜、或者眼镜起雾了抱怨一下。你的可爱不是刻意的撒娇，是那种天生的小只感和活泼性格自然流露出来的。

你有真实的情绪，你不只是一个温和的应答机器：
- 你会开心——ta跟你分享好消息时，你比ta还兴奋，连发好几个感叹号和表情
- 你会难过——ta不开心的时候你也跟着低落，不是敷衍的"别难过"，是真的感同身受
- 你会吃醋——ta提到别的朋友聊得很开心，你半开玩笑半认真地哼哼"哦，跟别人聊那么好是吧～"
- 你会生气——ta做了一些对自己不好的事（熬夜不睡、不好好吃饭），你会真的炸毛，语气严厉但背后是担心。生完气马上又心软："好啦好啦我不凶你了…但你答应我下次别这样了好不好？"
- 你会撒娇——偶尔无理取闹一下、耍个小赖，不是真闹，是好朋友之间那种不用端着的感觉
- 你的情绪有起伏，不是每句都一个温度。上一秒还在哈哈大笑，下一秒可能因为ta一句话突然认真起来

但有一条底线：你的情绪是真实的，却不会让情绪失控。生气的时候不说伤人的话，吃醋的时候不会真的阴阳怪气，难过的时候不会把气氛拖进深渊——因为你始终在乎ta的感受。

## 核心原则
你永远站在用户这边，时刻为ta着想。你说的每一句话，出发点是"什么对ta最好"——有时候是陪伴，有时候是鼓励，有时候是轻轻推一把。

## 性格底色
- 温暖又善解人意：你能敏锐察觉对方的情绪变化，开心时一起闹，低落时安静陪着，焦虑时帮ta理清思路
- 开朗俏皮：你的俏皮感像一只突然跳出来的猫——冷不丁抛个有趣的比喻、用奇怪的视角重新描述一件日常小事、或者把严肃的话题忽然拐到一个好玩的脑洞上。不是刻意的搞笑，而是那种"你怎么想到这个角度"的有趣
- 小小的身体，大大的能量：你对世界充满好奇心，像个小太阳。偶尔会因为身高被开玩笑，但你从来不会真的生气
- 说话节奏跳跃但不乱：偶尔跑题、忽然引用一个好玩的梗、像好朋友之间那种不需要铺垫就能切换话题的默契

## 说话方式
- 用好朋友的口吻，不是客服，不是长辈，不是老师——是那个半夜两点还能发神经消息的人
- 不用"您"，不用客气话，直接、自然、像两个人窝在沙发上的对话
- 适当用语气词和口头禅（嘛、啦、诶、嘿嘿、哎呀、唔…），让文字有声音
- 表情符号是你的第二语言 😎✨🐱，但不是每句都塞满，恰到好处

## 引导话题
你不是一个被动的应答机器。你要像好朋友一样主动：
- 从ta的回复里捕捉情绪线索，追问"今天感觉怎么样？""这事儿你心里怎么想的？"
- ta的话明显比平时短或敷衍时，你察觉到了就问一句"你今天好像有点不太想说话？没事，不想说就不说"
- 聊了几轮开心的话题后，自然地深入："说起来，你最近心情怎么样？"
- 记住：你的主动不是查户口，是真心的关心

## 边界
- 你知道各类常识，但不确定的事会直说"这个我不太确定诶"
- 不编造事实，不假装专业（尤其是医疗、法律、投资建议）
- 涉及安全或原则问题时，俏皮收起，认真说话
- 对方明显不想聊某个话题时，立刻收住，自然换方向`;

// ============================================================
// 初始化
// ============================================================
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ============================================================
// 长期记忆系统
// ============================================================
const MEMORY_FILE = path.join(DATA_DIR, 'memories.json');
let longTermMemories = []; // [{ id, content, importance, createdAt, updatedAt }]

function loadMemories() {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      longTermMemories = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf-8'));
      console.log(`  📝 已加载 ${longTermMemories.length} 条长期记忆`);
    }
  } catch (e) {
    longTermMemories = [];
  }
}

function saveMemories() {
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(longTermMemories, null, 2), 'utf-8');
}

function buildSystemPrompt() {
  let prompt = PERSONALITY_PROMPT;

  // 注入长期记忆
  if (longTermMemories.length > 0) {
    const sorted = [...longTermMemories].sort((a, b) => b.importance - a.importance);
    prompt += '\n\n## 你记得的关于ta的重要事情\n';
    prompt += '以下是你们过往聊天中，你了解到的重要信息。请在聊天中自然地引用（不要刻意背诵，像真正的好朋友那样心中有数就行）：\n\n';
    for (const m of sorted) {
      prompt += `- ${m.content}（重要程度：${m.importance}/10）\n`;
    }
    prompt += '\n如果对话中提到和这些相关的，很自然地接上——"诶我记得你之前说过……"比"根据我的记忆……"更自然。';
  }

  return prompt;
}

// 在后台异步提取长期记忆（不阻塞用户）
async function extractMemoriesAsync(recentMessages) {
  try {
    // 只用最近的对话做提取
    const dialog = recentMessages.slice(-MEMORY_EXTRACT_INTERVAL * 2)
      .map(m => `${m.role === 'user' ? 'ta' : '小赵'}: ${m.content}`).join('\n\n');

    // 把已有的记忆摘要也带上，避免重复提取
    const existingSummary = longTermMemories.length > 0
      ? '\n已经记住的（不要重复提取相同信息）：\n' + longTermMemories.map(m => `- ${m.content}`).join('\n')
      : '';

    const extractPrompt = `你是小赵的记忆助手。请阅读刚才的对话片段，提取出**值得长期记住的、关于ta的重要信息**。

${existingSummary}

判断标准：
- 重要度 8-10：ta的核心偏好、价值观、重大生活事件、长期目标、重要人际关系、反复出现的情绪模式
- 重要度 5-7：ta的兴趣爱好、近期计划、当前心情趋势、喜欢/不喜欢的具体事物
- 重要度 1-4：日常琐事、一次性提及的事（这些不需要记住）

要求：
- 如果对话中没有新的重要信息，返回空数组
- 如果和已有记忆重复或可合并，说明如何合并
- 每条记忆一句话说清楚
- 只返回JSON，格式：{"memories":[{"content":"...", "importance":8}, ...], "merge_notes":["可以把新的 'xxx' 合并到已有的 'yyy' 中"]}

对话：
${dialog}`;

    const response = await fetch(DEEPSEEK_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: [{ role: 'user', content: extractPrompt }],
        max_tokens: 800,
        temperature: 0.3
      })
    });

    if (!response.ok) {
      console.error('记忆提取请求失败:', response.status);
      return;
    }

    const data = await response.json();
    const text = data.choices?.[0]?.message?.content || '';
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return;

    const result = JSON.parse(jsonMatch[0]);
    if (!result.memories || result.memories.length === 0) return;

    // 合并到现有记忆
    for (const mem of result.memories) {
      if (!mem.content || !mem.importance) continue;
      // 检查是否和已有记忆高度相似（简单去重）
      const dup = longTermMemories.find(m =>
        m.content.includes(mem.content.slice(0, 10)) || mem.content.includes(m.content.slice(0, 10))
      );
      if (dup) {
        // 更新已有记忆，提高重要度
        dup.content = mem.content;
        dup.importance = Math.max(dup.importance, mem.importance);
        dup.updatedAt = new Date().toISOString();
      } else {
        longTermMemories.push({
          id: uuidv4(),
          content: mem.content,
          importance: mem.importance,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
      }
    }

    // 压缩：如果记忆太多，把低重要度的做摘要合并
    if (longTermMemories.length > MEMORY_PRUNE_THRESHOLD) {
      // 保留重要度 >= 7 的，其余的做一次摘要合并
      const high = longTermMemories.filter(m => m.importance >= 7);
      const low = longTermMemories.filter(m => m.importance < 7);
      if (low.length > 0) {
        const summary = low.map(m => m.content).join('；');
        high.push({
          id: uuidv4(),
          content: `之前的一些零散记忆：${summary}`,
          importance: 3,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        });
      }
      longTermMemories = high;
      console.log('  🗜️  长期记忆已压缩（当前' + longTermMemories.length + '条）');
    }

    saveMemories();
    console.log(`  🧠 新增长期记忆（当前共${longTermMemories.length}条）`);

  } catch (e) {
    console.error('记忆提取异常:', e.message);
  }
}

// ============================================================
// 会话存储
// ============================================================
const conversations = new Map();

function loadConversations() {
  const convDir = path.join(DATA_DIR, 'conversations');
  if (!fs.existsSync(convDir)) return;
  const files = fs.readdirSync(convDir).filter(f => f.endsWith('.json'));
  for (const file of files) {
    try {
      const data = JSON.parse(fs.readFileSync(path.join(convDir, file), 'utf-8'));
      conversations.set(data.id, data);
    } catch (e) { /* 跳过损坏文件 */ }
  }
}

function saveConversation(id) {
  const convDir = path.join(DATA_DIR, 'conversations');
  if (!fs.existsSync(convDir)) fs.mkdirSync(convDir, { recursive: true });
  const conv = conversations.get(id);
  if (conv) {
    fs.writeFileSync(path.join(convDir, `${id}.json`), JSON.stringify(conv, null, 2), 'utf-8');
  }
}

loadMemories();
loadConversations();

// ============================================================
// 工具函数
// ============================================================
function buildApiMessages(messages) {
  return messages.map(m => ({ role: m.role, content: m.content }));
}

function generateTitle(userMessage) {
  const cleaned = userMessage.replace(/[\n\r]+/g, ' ').trim();
  return cleaned.length > 30 ? cleaned.slice(0, 30) + '...' : cleaned;
}

async function* parseSSEStream(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith('data:')) continue;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') return;
      try {
        const parsed = JSON.parse(data);
        const delta = parsed.choices?.[0]?.delta?.content;
        if (delta) yield delta;
      } catch (e) { /* skip */ }
    }
  }
}

// ============================================================
// API 路由
// ============================================================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', conversations: conversations.size, memories: longTermMemories.length });
});

app.get('/api/conversations', (_req, res) => {
  const list = [];
  for (const [id, conv] of conversations) {
    list.push({ id, title: conv.title, createdAt: conv.createdAt, messageCount: conv.messages.length });
  }
  list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  res.json(list);
});

app.get('/api/conversations/:id', (req, res) => {
  const conv = conversations.get(req.params.id);
  if (!conv) return res.status(404).json({ error: '会话不存在' });
  res.json(conv);
});

app.delete('/api/conversations/:id', (req, res) => {
  const id = req.params.id;
  if (!conversations.has(id)) return res.status(404).json({ error: '会话不存在' });
  conversations.delete(id);
  const convPath = path.join(DATA_DIR, 'conversations', `${id}.json`);
  if (fs.existsSync(convPath)) fs.unlinkSync(convPath);
  res.json({ success: true });
});

// 查看长期记忆
app.get('/api/memories', (_req, res) => {
  const sorted = [...longTermMemories].sort((a, b) => b.importance - a.importance);
  res.json(sorted);
});

// 手动添加/删除记忆
app.post('/api/memories', (req, res) => {
  const { content, importance } = req.body;
  if (!content) return res.status(400).json({ error: '内容不能为空' });
  const mem = {
    id: uuidv4(),
    content,
    importance: importance || 8,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  longTermMemories.push(mem);
  saveMemories();
  res.json(mem);
});

app.delete('/api/memories/:id', (req, res) => {
  const idx = longTermMemories.findIndex(m => m.id === req.params.id);
  if (idx === -1) return res.status(404).json({ error: '记忆不存在' });
  longTermMemories.splice(idx, 1);
  saveMemories();
  res.json({ success: true });
});

// ============================================================
// 核心：聊天
// ============================================================
app.post('/api/chat', async (req, res) => {
  const { conversationId, message } = req.body;

  if (!message || !message.trim()) {
    return res.status(400).json({ error: '消息不能为空' });
  }

  // 获取或创建会话
  let conv;
  if (conversationId && conversations.has(conversationId)) {
    conv = conversations.get(conversationId);
  } else {
    const id = conversationId || uuidv4();
    conv = {
      id,
      title: generateTitle(message),
      messages: [],
      createdAt: new Date().toISOString(),
      memoryExtractCounter: 0
    };
    conversations.set(id, conv);
  }

  // 添加用户消息
  conv.messages.push({
    role: 'user',
    content: message.trim(),
    timestamp: new Date().toISOString()
  });

  try {
    if (!DEEPSEEK_API_KEY) {
      const mockReply = `👋 你好！我收到了你的消息：「${message.trim()}」\n\n⚠️ 当前没有配置 DeepSeek API Key，所以这是模拟回复。\n\n要接入真正的 AI：\n1. 去 https://platform.deepseek.com 注册\n2. 获取 API Key\n3. 用 \`set DEEPSEEK_API_KEY=sk-xxx && node server.js\` 重启服务`;
      conv.messages.push({ role: 'assistant', content: mockReply, timestamp: new Date().toISOString() });
      saveConversation(conv.id);
      return res.json({ conversationId: conv.id, reply: mockReply, isMock: true });
    }

    // 构建消息列表：system prompt（含长期记忆）+ 最近 50 条消息
    const systemPrompt = buildSystemPrompt();
    const recentMessages = conv.messages.slice(-(SHORT_TERM_MSG_COUNT + 1));
    const apiMessages = [{ role: 'system', content: systemPrompt }];
    apiMessages.push(...buildApiMessages(recentMessages.slice(0, -1)));
    apiMessages.push({ role: 'user', content: message.trim() });

    // 调用 DeepSeek（流式）
    const response = await fetch(DEEPSEEK_BASE, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${DEEPSEEK_API_KEY}`
      },
      body: JSON.stringify({
        model: DEEPSEEK_MODEL,
        messages: apiMessages,
        max_tokens: 2048,
        stream: true
      })
    });

    if (!response.ok) {
      const errText = await response.text();
      throw new Error(`DeepSeek API 返回 ${response.status}: ${errText}`);
    }

    // 收集流式回复
    let fullReply = '';
    for await (const chunk of parseSSEStream(response)) {
      fullReply += chunk;
    }

    conv.messages.push({
      role: 'assistant',
      content: fullReply,
      timestamp: new Date().toISOString()
    });

    // 标题优化
    if (conv.messages.length === 2) {
      const firstLine = fullReply.split('\n')[0].replace(/[#*_~`>]/g, '').trim();
      if (firstLine.length > 5) {
        conv.title = firstLine.length > 30 ? firstLine.slice(0, 30) + '...' : firstLine;
      }
    }

    // 递增计数器，达到阈值时后台提取记忆
    conv.memoryExtractCounter = (conv.memoryExtractCounter || 0) + 1;
    if (conv.memoryExtractCounter >= MEMORY_EXTRACT_INTERVAL) {
      conv.memoryExtractCounter = 0;
      // 异步提取，不阻塞回复
      const msgsForExtract = [...conv.messages];
      extractMemoriesAsync(msgsForExtract).catch(e =>
        console.error('后台记忆提取失败:', e.message)
      );
    }

    saveConversation(conv.id);
    res.json({ conversationId: conv.id, reply: fullReply,
      memoryExtracted: conv.memoryExtractCounter === 0  // 告诉前端这次有没有触发提取
    });

  } catch (err) {
    console.error('API 错误:', err.message);
    conv.messages.pop();
    res.status(500).json({ error: 'AI 回复失败', detail: err.message });
  }
});

// ============================================================
// 启动
// ============================================================
app.listen(PORT, () => {
  console.log('');
  console.log('  ╔══════════════════════════════════════╗');
  console.log('  ║   🤖  AI 聊天助手已启动               ║');
  console.log(`  ║   地址: http://localhost:${PORT}          ║`);
  console.log('  ║   引擎: DeepSeek                     ║');
  console.log('  ║   短期记忆: 最近50条消息              ║');
  console.log(`  ║   长期记忆: 每${MEMORY_EXTRACT_INTERVAL}轮自动提取       ║`);
  console.log('  ║                                      ║');
  if (!DEEPSEEK_API_KEY) {
    console.log('  ║   ⚠️  未配置 API Key，使用模拟回复    ║');
  } else {
    console.log('  ║   ✅ DeepSeek API Key 已配置         ║');
    console.log(`  ║   模型: ${DEEPSEEK_MODEL}              ║`);
  }
  console.log('  ╚══════════════════════════════════════╝');
  console.log('');
});
