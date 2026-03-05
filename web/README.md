# AI Chat Demo (个人学习项目)

这个仓库包含一个简单的 AI 聊天演示，用于**个人探索和学习**如何结合前后端实现流式对话。

## 项目结构

- **server/** – Node.js + TypeScript 后端，使用 Express 提供一个 `/api/chat/stream` 接口，代理 DeepSeek/OpenAI 的聊天 API 并将结果以 SSE 流式转发给前端。
- **web/** – Vue 3 + TypeScript + Vite 前端，`Chat.vue` 显示对话，`useChat.ts` 负责发送请求并处理 `ReadableStream`，实现前端流式渲染。

主要功能包括：

1. 在后端使用 `axios` 获取流式响应，并通过 `res.write` 逐块转发。
2. 前端使用 `fetch` 和 `ReadableStream` 的 reader 逐步读取数据并更新 UI。
3. 支持“停止生成”、“清空对话”等基本交互。

## 快速运行

1. 在 `server` 目录下配置 `.env`：

   ```env
   DEEPSEEK_API_KEY=your_api_key_here
   ```
