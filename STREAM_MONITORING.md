# 流式请求监控说明

## 功能概述

扩展现在支持监控 **SSE (Server-Sent Events)** 和 **Fetch Stream** 流式响应的首 token 时间（TTFT - Time To First Token）。

## 工作原理

### 1. Content Script 注入
- 在每个页面加载时，`content.js` 会在页面上下文中拦截以下 API：
  - `fetch()` - 监控流式响应
  - `EventSource` - 监控 SSE 连接

### 2. 首 Token 检测
对于流式响应，扩展会：
1. 记录请求开始时间
2. 监听第一个数据块到达
3. 验证数据块是否包含有效内容（非空）
4. 计算 TTFT = 第一个数据块到达时间 - 请求开始时间
5. 将 TTFT 数据发送到 background script 存储

### 3. SSE 格式识别
对于 SSE 格式数据，扩展会识别以下模式：
```
data: {"id": "...", ...}
data: [DONE]
```

## 数据展示

### 统计页面
- **类型列**：显示请求类型
  - `普通` - 常规 HTTP 请求
  - `🔄 流式` - 流式请求（SSE/Stream）
  - `🔄 混合 (X/Y)` - 同一 URL 既有普通请求也有流式请求
- **平均耗时/TTFT 列**：
  - 对于流式请求，显示的是首 token 时间
  - 对于普通请求，显示的是完整请求耗时

### 详情模态窗口
- 查看单个 URL 的完整统计
- 趋势图展示 TTFT 随时间的变化
- 移动平均线帮助识别性能趋势

## 测试方法

### 测试 Sea-Labs API
访问支持流式响应的网站，例如：
```
https://sea-labs.ai/
```

在聊天界面发送消息，扩展会自动捕获：
- 请求 URL（例如：`/api/conversations`）
- 首 token 时间（从请求发送到第一个 `data:` 块返回的时间）

### 查看监控数据
1. 点击扩展图标 → 查看统计页面
2. 在列表中找到流式请求（标记为 `🔄 流式`）
3. 点击「详情」按钮查看：
   - 平均 TTFT
   - 最小/最大 TTFT
   - TTFT 趋势图

### 验证捕获成功
打开 Chrome DevTools → 扩展 Service Worker 控制台，应该能看到：
```
保存流式请求 TTFT: https://... - XXXms
```

## 数据结构

流式请求保存的数据：
```javascript
{
  url: "https://sea-labs.ai/api/conversations",
  duration: 150,        // TTFT (ms)
  ttft: 150,            // 首 token 时间
  timestamp: 1738051200000,
  type: "stream",       // 标记为流式
  isStream: true,
  firstChunkSize: 256   // 第一个数据块大小（字节）
}
```

## 注意事项

### 兼容性
- 仅监控通过 `fetch()` 和 `EventSource` 发起的流式请求
- WebSocket 需要单独处理（未包含在当前版本）
- 仅在页面 JavaScript 上下文中有效（不监控 Service Worker 内的请求）

### 性能影响
- Content Script 会在每个页面注入，但只拦截 API，不主动读取数据
- 流式数据只读取第一个 chunk，之后立即释放
- 对页面性能影响极小

### 隐私
- 所有数据仅存储在本地浏览器
- 不会上传任何内容到服务器
- 可以随时清空数据

## 常见问题

**Q: 为什么看不到某些流式请求？**
A: 可能原因：
1. 请求是通过 WebSocket 发送的（当前版本不支持）
2. 第一个数据块为空或无效
3. Content Script 注入失败

**Q: TTFT 数据是否准确？**
A: TTFT 测量的是 JavaScript 层面的时间，包括：
- 网络传输时间
- 浏览器解析时间
- JavaScript 执行延迟

不包括 DNS 查询和 TLS 握手时间。

**Q: 如何区分普通请求和流式请求？**
A: 扩展会检查：
1. 响应头 `content-type` 是否为 `text/event-stream` 或 `application/x-ndjson`
2. 响应是否有 `body` 流
3. 是否通过 `EventSource` API

## 未来改进

- [ ] 支持 WebSocket 监控
- [ ] 记录完整流的总耗时
- [ ] 记录 token 吞吐率（tokens/second）
- [ ] 支持自定义 TTFT 阈值告警
- [ ] 导出流式请求的详细时序数据
