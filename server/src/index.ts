import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
// 这里使用命名空间导入的写法，兼容 CommonJS 风格的 dotenv 导出
import * as dotenv from "dotenv";
import axios from "axios";

// 在项目启动时尽早加载 .env 文件中的环境变量（如 PORT、DEEPSEEK_API_KEY 等）
dotenv.config();

// 从环境变量中读取端口号，默认使用 3000 端口
const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;

// 创建一个 Express 应用实例
const app = express();

// ====== 全局中间件配置部分 START ======

// 允许跨域访问，方便前端本地开发（Vite dev server）调用这个后端
app.use(
  cors({
    origin: "*", // 学习阶段先放开，生产环境建议限制为具体域名
  }),
);

// 解析 JSON 请求体，方便在 POST 接口中通过 req.body 读取数据
app.use(express.json());

// 简单的请求日志中间件：打印请求方法和路径，便于调试
app.use((req: Request, _res: Response, next: NextFunction) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.path}`);
  next();
});

// ====== 全局中间件配置部分 END ======

// 健康检查接口：用于确认服务是否正常运行
app.get("/health", (_req: Request, res: Response) => {
  res.json({
    status: "ok",
    timestamp: new Date().toISOString(),
  });
});

// 一个示例 API，用来验证前后端联通（后面会新增 /api/chat/stream 等真正的业务接口）
app.get("/api/hello", (_req: Request, res: Response) => {
  res.json({
    message: "Hello from Express + TypeScript backend!",
  });
});

// === 核心接口：/api/chat/stream ===
// 作用：接收前端传来的对话消息，调用 DeepSeek 的聊天接口，并把模型返回的内容以“流”的形式转发给前端
app.post("/api/chat/stream", async (req: Request, res: Response) => {
  // 从请求体中读取 messages（对话历史），model（可选，自定义模型名），temperature（可选，控制随机性）
  const { messages, model, temperature } = req.body ?? {};

  // 基础的参数校验：messages 需要是数组，且至少包含一条消息
  if (!Array.isArray(messages) || messages.length === 0) {
    return res.status(400).json({
      error: "Invalid request body: `messages` must be a non-empty array.",
    });
  }

  // 从环境变量中读取 DeepSeek 的 API Key
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!apiKey) {
    // 学习环境下，如果忘了配置 key，可以直接在这里看到错误提示
    return res.status(500).json({
      error: "Missing DEEPSEEK_API_KEY in server environment.",
    });
  }

  try {
    // 告诉浏览器：接下来返回的是一个“事件流”（Server-Sent Events）
    // 这样浏览器/前端就可以一边收到一边处理，而不是等全部结果拼完再返回
    res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");

    // 如果你担心某些代理缓存，可以加上这一句
    res.flushHeaders?.();

    // 构造 DeepSeek 请求体：
    // - endpoint：官方文档为 https://api.deepseek.com/chat/completions
    // - 需要携带 stream: true 才会返回流式结果（SSE）
    const deepseekResponse = await axios.post(
      "https://api.deepseek.com/chat/completions",
      {
        model: model ?? "deepseek-chat",
        messages,
        stream: true,
        // 可以根据需要传入温度等参数
        ...(typeof temperature === "number" ? { temperature } : {}),
      },
      {
        // 关键：告诉 axios 我们要拿“流”而不是一次性拿完整 body
        responseType: "stream",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
      },
    );

    // DeepSeek 的响应是一个 Readable 流（Node.js 的流对象）
    const stream = deepseekResponse.data;

    // 当从 DeepSeek 收到一小块数据时，就转发一小块给前端
    stream.on("data", (chunk: Buffer) => {
      // chunk 是二进制 Buffer，这里直接写入 res，
      // 前端会拿到类似 `data: {...}\n\n` 这种 SSE 文本片段
      res.write(chunk);
    });

    // 当 DeepSeek 发送完所有数据后（包括 data: [DONE]）
    stream.on("end", () => {
      // 表示整个流结束，前端的 ReadableStream 也会结束
      res.end();
    });

    // 如果 DeepSeek 那边的请求失败或中断
    stream.on("error", (error: Error) => {
      console.error("DeepSeek stream error:", error);
      // 为了防止前端一直挂起，这里返回一个错误信息并结束响应
      if (!res.headersSent) {
        res.status(500).json({
          error: "Error while streaming from DeepSeek.",
          message: error.message,
        });
      } else {
        // 如果已经开始写入 SSE，则可以发送一条错误事件再结束
        res.write(`event: error\ndata: ${JSON.stringify({ message: error.message })}\n\n`);
        res.end();
      }
    });

    // 如果客户端（浏览器）主动断开连接（比如用户刷新/关闭页面）
    req.on("close", () => {
      // 及时关闭到 DeepSeek 的连接，避免资源泄漏
      if (typeof stream.destroy === "function") {
        stream.destroy();
      }
    });
  } catch (error: any) {
    // 注意：这里不要直接 JSON.stringify error.response.data，
    // 对于流式响应（IncomingMessage）那样会触发循环引用错误
    const status = error?.response?.status ?? 500;

    console.error(
      "Failed to call DeepSeek API:",
      status,
      error?.message ?? error,
    );

    // 尝试构造一份“安全可序列化”的错误信息返回前端
    const safeData =
      error?.response?.data && typeof error.response.data === "object"
        ? {
            // 很多 OpenAI/DeepSeek 风格错误是 { error: { message, type, ... } }
            ...(error.response.data.error ?? {}),
            status,
          }
        : {
            message: error?.message ?? "Unknown error",
            status,
          };

    if (!res.headersSent) {
      // 还没开始写 SSE 头部，可以正常用 JSON 返回错误
      return res.status(status).json({
        error: "Failed to call DeepSeek API.",
        detail: safeData,
      });
    }

    // 如果已经开始写 SSE，就发送一条错误事件，前端可以选择在流里捕获
    res.write(`event: error\ndata: ${JSON.stringify(safeData)}\n\n`);
    res.end();
  }
});

// 兜底 404 处理：所有未匹配的路由都会走到这里
app.use((req: Request, res: Response) => {
  res.status(404).json({
    error: "Not Found",
    path: req.path,
  });
});

// 全局错误处理中间件：集中处理未捕获的错误，防止服务直接崩溃
// 注意：这个中间件需要有 4 个参数 (err, req, res, next)，Express 才会识别为错误处理中间件
app.use(
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  (err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error("Unhandled error:", err);

    // 如果响应头已经发送（例如已经进入 SSE 流），这里只做日志记录，避免再次写入头部报错
    if (res.headersSent) {
      return;
    }

    res.status(500).json({
      error: "Internal Server Error",
      message: err.message,
    });
  },
);

// 启动 HTTP 服务器，开始监听指定端口
app.listen(PORT, () => {
  console.log(`🚀 Server is running at http://localhost:${PORT}`);
});

