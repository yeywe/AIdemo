import { ref, computed, nextTick } from 'vue'

// 聊天消息的“角色”类型：用户 / 助手 / 系统
// 对应后端 / OpenAI / DeepSeek 的 messages.role 字段
export type ChatRole = 'user' | 'assistant' | 'system'

// 一条聊天消息在前端里的结构
export interface ChatMessage {
  id: string // 用于 v-for 渲染时作为 key
  role: ChatRole // 角色（影响 UI 气泡位置、样式等）
  content: string // 文本内容
}

// 生成一个简单的唯一 ID（时间戳 + 随机数）
function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`
}

// 核心组合函数：负责管理整个聊天流程和状态
export function useChat() {
  // 整个对话的所有消息列表（包含历史上下文）
  const messages = ref<ChatMessage[]>([])
  // 输入框的当前文本
  const input = ref('')
  // 是否正在向后端发送请求 / 等待流式结果
  const loading = ref(false)
  // 最近一次请求的错误信息（如果有）
  const error = ref<string | null>(null)

  // 用于取消当前 fetch 请求的控制器（实现“停止生成”功能）
  let controller: AbortController | null = null

  // 只有当：不在 loading 中 且 输入框有非空文本时，才允许发送
  const canSend = computed(() => !loading.value && input.value.trim().length > 0)

  // 清空错误提示
  function resetError() {
    error.value = null
  }

  // 向 messages 里追加一条消息，并返回这条消息的引用
  function pushMessage(role: ChatRole, content: string) {
    const msg: ChatMessage = {
      id: createId(),
      role,
      content,
    }
    messages.value.push(msg)
    return msg
  }

  // 发送一条用户消息，并通过 SSE 流式接收 AI 回复
  // extraOptions 可以传模型名称、温度等参数
  async function sendMessage(extraOptions?: { model?: string; temperature?: number }) {
    const text = input.value.trim()
    // 没有内容或正在请求中时，不再触发
    if (!text || loading.value) return

    resetError()

    // 1. 先把用户当前输入，正式追加到对话历史里
    pushMessage('user', text)
    // 清空输入框
    input.value = ''

    // 2. 再加一条“空”的助手消息，用来容纳后面一点一点流过来的内容
    const assistantMsg = pushMessage('assistant', '')

    // 3. 开始调用后端流式接口
    loading.value = true
    // 如果之前已经有一个请求在进行了，先中断掉
    controller?.abort()
    controller = new AbortController()

    try {
      // 后端期望的请求体结构：messages + 可选的 model / temperature
      const payload = {
        messages: messages.value.map((m) => ({
          role: m.role,
          content: m.content,
        })),
        ...(extraOptions?.model ? { model: extraOptions.model } : {}),
        ...(typeof extraOptions?.temperature === 'number'
          ? { temperature: extraOptions.temperature }
          : {})
      }

      // 简化起见，这里直接写死了服务端地址
      // 如果你后面配了 Vite 代理，可以改成 '/api/chat/stream'
      const res = await fetch('http://localhost:3000/api/chat/stream', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      })

      // 如果后端响应异常，或者不支持流式（没有 body），直接抛错
      if (!res.ok || !res.body) {
        throw new Error(`请求失败：${res.status} ${res.statusText}`)
      }

      // 从 ReadableStream 里拿一个 reader，用于逐块读取数据
      const reader = res.body.getReader()
      const decoder = new TextDecoder('utf-8')

      // buffer：临时缓存当前这次收到但还没处理完的一整段文本
      // finished：标记是否收到了 [DONE]，从而可以主动结束循环
      let buffer = ''
      let finished = false

      // 不断从流里读取数据，直到 done === true 或者收到了 [DONE]
      while (!finished) {
        const { done, value } = await reader.read()
        if (done) break

        // 把二进制 Buffer 解码为字符串，追加到 buffer 后面
        buffer += decoder.decode(value, { stream: true })

        // SSE 协议是“按行”组织数据的，形如：
        // data: {...}\n
        // data: {...}\n
        // \n
        // 这里先按 \n 拆成多行，最后一行可能是不完整的，留到下一轮再拼
        const lines = buffer.split('\n')
        buffer = lines.pop() ?? ''

        for (const raw of lines) {
          const line = raw.trim()
          if (!line) continue

          // SSE 里既有 event: xxx 也有 data: xxx
          // 我们这里只关心 data: 开头的内容
          if (!line.startsWith('data:')) continue

          // 真正的 JSON 字符串在 data: 之后
          const data = line.slice('data:'.length).trim()
          if (!data) continue

          // 当 data === [DONE] 时，说明服务端传输结束
          if (data === '[DONE]') {
            finished = true
            break
          }

          try {
            // DeepSeek / OpenAI 的流式格式：
            // { choices: [{ delta: { content: "xxx" } }] }
            const parsed = JSON.parse(data)
            const delta = parsed.choices?.[0]?.delta
            const contentPiece: string = delta?.content ?? ''

            // 把当前这一小块内容追加到 assistantMsg 上
            if (contentPiece) {
              assistantMsg.content += contentPiece
              console.log('Appending content piece:', contentPiece)
              console.log('Current assistant content:', assistantMsg.content)
            // 手动触发响应式
            // 另一种做法是每次都“替换”数组引用，让 Vue 认为整个 messages 数组都变了，从而强制更新 UI：
              messages.value = [...messages.value]
              // 强制等待 UI 更新，确保流式渲染
              // await nextTick()
            }
          } catch (e) {
            // 某一行解析失败（比如不是 JSON），打印日志方便排查，但不中断整体流
            console.error('解析 SSE data 出错：', e, data)
          }
        }
      }
    } catch (e: any) {
      // fetch / 流式读取过程中出现异常（网络中断、用户手动取消等）
      console.error(e)
      error.value = e?.message ?? '请求出错'
      // 如果这次请求完全没有产生任何 AI 内容，就干脆把占位的助手消息删掉
      if (!assistantMsg.content) {
        messages.value = messages.value.filter((m) => m.id !== assistantMsg.id)
      }
    } finally {
      // 无论成功 / 失败 / 中断，最后都要把 loading 置为 false
      loading.value = false
    }
  }

  // 手动停止当前的流式请求
  function stopStreaming() {
    if (controller) {
      controller.abort()
      controller = null
    }
    loading.value = false
  }

  // 清空整个对话 & 错误
  function clearMessages() {
    messages.value = []
    error.value = null
  }

  // 对外暴露给组件使用的响应式数据和方法
  return {
    messages,
    input,
    loading,
    error,
    canSend,
    sendMessage,
    stopStreaming,
    clearMessages,
  }
}

