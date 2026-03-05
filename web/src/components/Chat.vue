<script setup lang="ts">
// 引入我们刚才写好的组合函数，里面封装了聊天相关的所有逻辑
import { useChat } from "../composables/useChat";

// 通过 useChat 取出需要在模板中用到的响应式数据和方法
// - messages：当前对话的所有消息
// - input：输入框内容
// - loading：是否正在等待 AI 回复
// - error：最近一次请求错误信息
// - canSend：是否允许发送（输入框非空 + 非 loading）
// - sendMessage：发送当前输入内容
// - stopStreaming：中断当前流式回复
// - clearMessages：清空整个聊天记录
const {
  messages,
  input,
  loading,
  error,
  canSend,
  sendMessage,
  stopStreaming,
  clearMessages,
} = useChat();

// 处理“按 Enter 发送”行为
// 这里用了 @keydown.enter.exact.prevent，所以只在“单独按 Enter”时触发；
// Shift+Enter 仍然可以换行输入
function onEnterSend() {
  if (!canSend.value) return;
  sendMessage();
}
</script>

<template>
  <!-- 整个聊天页面的铺满背景容器 -->
  <div class="chat-page">
    <!-- 中间白色卡片区域 -->
    <div class="chat-container">
      <!-- 头部：标题 + 清空按钮 -->
      <header class="chat-header">
        <h1>AI Chat Demo</h1>
        <button class="clear-btn" @click="clearMessages" :disabled="loading">
          清空对话
        </button>
      </header>

      <!-- 中间主区域：消息列表 / 空状态提示 -->
      <main class="chat-main">
        <!-- 没有任何消息时，展示一个“开始对话”的空态 -->
        <div v-if="messages.length === 0" class="chat-empty">
          <p>开始和你的 AI 助手对话吧～</p>
        </div>

        <!-- 有消息时，按时间顺序渲染消息列表 -->
        <div v-else class="chat-messages">
          <div
            v-for="m in messages"
            :key="m.id"
            class="chat-message"
            :class="`chat-message--${m.role}`"
          >
            <!-- 左（或右）侧的小圆头像：区分“我”和“AI” -->
            <div class="chat-avatar">
              <span v-if="m.role === 'user'">我</span>
              <span v-else>AI</span>
            </div>
            <!-- 聊天气泡：展示每条消息的文本内容 -->
            <div class="chat-bubble">
              <!-- 用 <pre> + white-space: pre-wrap，保留换行格式 -->
              <pre class="chat-content">{{ m.content }}</pre>
            </div>
          </div>
        </div>
      </main>

      <!-- 底部输入区域：输入框 + 状态提示 + 按钮 -->
      <footer class="chat-footer">
        <div class="input-wrapper">
          <!-- 文本输入框，双向绑定到 useChat 的 input 状态 -->
          <textarea
            v-model="input"
            :disabled="loading"
            class="chat-input"
            rows="3"
            placeholder="输入你的问题，然后按 Enter 或点击发送（Shift+Enter 换行）"
            @keydown.enter.exact.prevent="onEnterSend"
          />
          <div class="chat-actions">
            <!-- 左侧：当前状态文案 -->
            <span v-if="loading" class="chat-status">AI 正在思考中...</span>
            <span v-else class="chat-status"
              >已连接 http://localhost:3000/api/chat/stream</span
            >

            <!-- 右侧：发送 / 停止按钮（根据 loading 切换） -->
            <button
              v-if="!loading"
              class="send-btn"
              :disabled="!canSend"
              @click="sendMessage()"
            >
              发送
            </button>
            <button v-else class="stop-btn" @click="stopStreaming">
              停止生成
            </button>
          </div>
        </div>

        <!-- 错误提示条：由 useChat 的 error 决定是否展示 -->
        <p v-if="error" class="chat-error">
          {{ error }}
        </p>
      </footer>
    </div>
  </div>
</template>

<style scoped>
.chat-page {
  height: 100vh;
  width: 100%;
  display: flex;
  justify-content: center;
  align-items: stretch;
  background: radial-gradient(
    circle at top,
    #f5f7ff 0,
    #e4ecff 40%,
    #f5f7ff 100%
  );
  padding: 24px;
  box-sizing: border-box;
  font-family:
    system-ui,
    -apple-system,
    BlinkMacSystemFont,
    "SF Pro Text",
    sans-serif;
}

.chat-container {
  width: 100%;
  max-width: 900px;
  background: white;
  border-radius: 18px;
  box-shadow:
    0 18px 45px rgba(15, 23, 42, 0.08),
    0 0 0 1px rgba(15, 23, 42, 0.03);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.chat-header {
  padding: 16px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid rgba(148, 163, 184, 0.25);
  backdrop-filter: blur(12px);
  position: sticky;
  top: 0;
  background: rgba(248, 250, 252, 0.9);
  z-index: 10;
}

.chat-header h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: #0f172a;
}

.clear-btn {
  border: none;
  background: transparent;
  color: #64748b;
  font-size: 13px;
  padding: 4px 10px;
  border-radius: 999px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.clear-btn:hover:not(:disabled) {
  background: rgba(148, 163, 184, 0.16);
  color: #0f172a;
}

.clear-btn:disabled {
  opacity: 0.4;
  cursor: default;
}

.chat-main {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px 0;
}

.chat-empty {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #94a3b8;
  font-size: 14px;
}

.chat-messages {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 12px;
}

.chat-message {
  display: flex;
  gap: 10px;
  align-items: flex-start;
}

.chat-message--user {
  flex-direction: row-reverse;
}

.chat-avatar {
  width: 28px;
  height: 28px;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 600;
  color: white;
  flex-shrink: 0;
}

.chat-message--user .chat-avatar {
  background: linear-gradient(135deg, #0ea5e9, #6366f1);
}

.chat-message--assistant .chat-avatar {
  background: linear-gradient(135deg, #22c55e, #16a34a);
}

.chat-bubble {
  max-width: 80%;
  padding: 10px 12px;
  border-radius: 16px;
  font-size: 14px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.chat-message--user .chat-bubble {
  background: #0f172a;
  color: #e5e7eb;
  border-bottom-right-radius: 4px;
}

.chat-message--assistant .chat-bubble {
  background: #f8fafc;
  border: 1px solid rgba(148, 163, 184, 0.4);
  color: #0f172a;
  border-bottom-left-radius: 4px;
}

.chat-content {
  margin: 0;
  font-family: inherit;
  background: transparent;
  text-align: left;
  white-space: pre-wrap;
}

.chat-footer {
  border-top: 1px solid rgba(148, 163, 184, 0.25);
  padding: 10px 20px 14px;
  background: #f8fafc;
  position: sticky;
  bottom: 0;
}

.input-wrapper {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.chat-input {
  width: 100%;
  resize: none;
  box-sizing: border-box;
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(148, 163, 184, 0.7);
  font-size: 14px;
  outline: none;
  background: white;
  color: #333;
  transition: all 0.15s ease;
}

.chat-input:focus {
  border-color: #6366f1;
  box-shadow: 0 0 0 1px rgba(99, 102, 241, 0.4);
}

.chat-input:disabled {
  background: #e5e7eb;
  cursor: not-allowed;
}

.chat-actions {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.chat-status {
  font-size: 12px;
  color: #94a3b8;
}

.send-btn,
.stop-btn {
  border: none;
  border-radius: 999px;
  padding: 6px 16px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.15s ease;
}

.send-btn {
  background: linear-gradient(135deg, #6366f1, #4f46e5);
  color: white;
  box-shadow: 0 6px 16px rgba(79, 70, 229, 0.35);
}

.send-btn:disabled {
  opacity: 0.4;
  box-shadow: none;
  cursor: default;
}

.send-btn:not(:disabled):hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 25px rgba(79, 70, 229, 0.4);
}

.stop-btn {
  background: #f97316;
  color: white;
  box-shadow: 0 6px 16px rgba(248, 113, 113, 0.25);
}

.stop-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 10px 25px rgba(248, 113, 113, 0.35);
}

.chat-error {
  margin-top: 8px;
  font-size: 12px;
  color: #b91c1c;
}
</style>
