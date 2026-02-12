# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

**Slowdown Whistleblower（变慢吹哨人）** - 一个 Chrome 扩展程序，为用户提供网站变慢的客观证据。

### 项目初心

用户经常感觉某个网站变慢了，但只能说"我感觉慢了"，却空口无凭。服务端有监控系统，但用户看不到那些数据。

这个项目的目标是**把监控能力带给用户**，让用户能够：
- 用数据说话，而不是凭感觉
- 证明"这周确实比上周慢了"
- 成为有证据支撑的"变慢吹哨人"

### 核心功能

追踪和统计网站网络请求的历史性能数据，包括：
- 普通 HTTP 请求的响应时间
- 流式请求（SSE/Stream）的 TTFT、First Content Time、Total Duration
- 百分位统计（P50/P90/P95/P99）
- 历史趋势对比

## Architecture

### Core Components

1. **background.js** - Service Worker（后台服务）
   - 使用 `chrome.webRequest` API 监控所有网络请求
   - 捕获请求开始和完成时间，计算耗时
   - 将性能数据存储到 `chrome.storage.local`
   - 定期清理过期数据（根据用户配置的保留时间）
   - 监控的请求类型：`main_frame`、`xmlhttprequest`、`fetch`

2. **content.js** - Content Script（页面注入脚本）
   - 注入到每个页面的 JavaScript 上下文
   - 拦截 `fetch()` 和 `EventSource` API
   - 监控流式响应（SSE/Stream）的首 token 时间（TTFT）
   - 通过 `chrome.runtime.sendMessage` 发送数据到 background
   - 详细文档见 [STREAM_MONITORING.md](./STREAM_MONITORING.md)

3. **popup.html/js** - 浏览器扩展弹窗
   - 点击扩展图标时显示的小弹窗
   - 提供快捷入口：查看统计页面、打开调试工具
   - 显示扩展运行状态

4. **stats.html/js/css** - 统计页面
   - 独立的全页面统计界面
   - 展示按 URL 分组的性能统计
   - 使用 Chart.js 绘制 Grafana 风格的趋势图（本地打包）
   - 支持搜索、过滤、排序、忽略查询参数
   - 可配置数据保留时间（7/14/30/90天）
   - 支持导出 JSON 格式数据
   - 模态窗口展示详细统计和趋势图

5. **debug.html** - 调试工具（开发用）
   - 扩展状态检查
   - 存储数据查看和清空
   - Chart.js 库测试
   - 流式监控功能测试

6. **manifest.json** - 扩展配置
   - Manifest V3 格式
   - 权限：`webRequest`、`storage`、`tabs`、`alarms`、`<all_urls>`
   - Content Scripts 配置：在所有页面注入 content.js

### Data Structure

**普通请求数据格式：**
```javascript
{
  url: string,          // 请求的完整 URL
  duration: number,     // 耗时（毫秒）
  timestamp: number,    // 请求时间戳
  type: string,         // 请求类型 (main_frame/xmlhttprequest/fetch)
  statusCode: number    // HTTP 状态码
}
```

**流式请求数据格式（新版本）：**
```javascript
{
  url: string,          // 请求的完整 URL
  duration: number,     // 主要耗时指标（优先使用 firstContentTime）
  timestamp: number,    // 请求时间戳
  type: 'stream',       // 固定为 'stream'
  isStream: true,       // 标记为流式请求
  statusCode: number,   // HTTP 状态码
  firstChunkSize: number, // 第一个数据块大小（字节，可选）

  // 流式请求的详细时间指标
  streamMetrics: {
    ttft: number | null,              // 首个数据块时间（毫秒）
    firstContentTime: number | null,  // 首个 content 字段时间（毫秒）
    totalDuration: number | null      // 完整流耗时（毫秒）
  }
}
```

**注意**：
- `streamMetrics` 中的三个字段可能为 `null`，取决于监控方式：
  - 通过 content.js 拦截：可以获取全部三个指标
  - 通过 background.js 识别：只能获取 `totalDuration`
- 老数据可能没有 `streamMetrics` 字段，会被当作普通请求处理

数据存储在 `chrome.storage.local`:
- `performanceData`: Array - 所有性能记录
- `settings`: Object - 用户设置（retentionDays）

### Key Features

- **自动监控**：安装后自动开始记录所有网络请求
- **流式请求识别**：自动识别 Content-Type 为 `text/event-stream` 的流式响应
- **多维度统计**：支持 P50/P90/P95/P99 百分位统计
- **数据限制**：默认最多保存 1 亿条记录（可配置），超出后删除最旧的
- **定期清理**：每小时检查一次，删除超过保留时间的数据
- **本地存储**：所有数据仅存储在本地，不上传服务器
- **向后兼容**：自动兼容旧版本的数据格式

## Development

### Testing the Extension

1. 在 Chrome 中加载扩展：
   ```
   chrome://extensions/ → 开启"开发者模式" → "加载已解压的扩展程序"
   ```

2. 使用扩展：
   - 点击扩展图标 → 打开 popup.html 弹窗
   - 点击「查看统计页面」→ 打开 stats.html
   - 点击「调试工具」→ 打开 debug.html

3. 查看后台服务日志：
   ```
   chrome://extensions/ → 找到扩展 → "Service Worker" → 点击查看控制台
   ```

4. 查看存储数据：
   ```javascript
   // 在 debug.html 或 stats.js 的控制台中执行
   chrome.storage.local.get(['performanceData', 'settings'], console.log)
   ```

5. 测试流式监控：
   - 访问 debug.html → 流式监控测试
   - 打开浏览器控制台查看 `[Chrome Stats]` 日志
   - 访问支持 SSE 的网站（如 sea-labs.ai）并触发请求

### Modifying Monitored Request Types

在 `background.js` 中修改 `onBeforeRequest` 监听器的条件：
```javascript
if (details.type === 'main_frame' || details.type === 'xmlhttprequest' || details.type === 'fetch') {
  // 添加其他类型如: 'script', 'stylesheet', 'image' 等
}
```

### Data Storage Limits

Chrome 扩展存储限制：
- `chrome.storage.local`：无限制（但建议控制在合理范围）
- 代码中限制：最多 10000 条记录

### File Structure

```
chrome_stat/
├── manifest.json                   # 扩展配置，定义权限和入口
├── background.js                   # 后台服务，核心监控逻辑
├── content.js                      # Content Script，拦截流式请求
├── popup.html / popup.js           # 扩展弹窗
├── stats.html / stats.js / stats.css  # 统计页面
├── debug.html                      # 调试工具（开发用）
├── chart.umd.js                    # Chart.js 库（本地打包）
├── chartjs-adapter-date-fns.bundle.js  # Chart.js 日期适配器
├── icons/                          # 扩展图标（16x16, 48x48, 128x128）
├── README.md                       # 用户文档
├── CLAUDE.md                       # 开发者文档（本文件）
└── STREAM_MONITORING.md            # 流式监控详细文档
```

## Common Tasks

### Adding New Statistics

在 `stats.js` 的 `groupByUrl()` 函数中添加新的统计计算：
```javascript
// 例如：计算中位数
const median = durations.sort()[Math.floor(durations.length / 2)];
```

### Changing Data Retention Options

在 `stats.html` 中修改 `<select id="retentionDays">` 的选项。

### Adding URL Filtering Rules

在 `background.js` 的 `savePerformanceData()` 函数中添加过滤逻辑：
```javascript
// 例如：忽略某些域名
if (data.url.includes('analytics.google.com')) return;
```

## Stream Monitoring Implementation

### 监控方式

扩展使用**双层监控**策略来捕获流式请求：

1. **background.js (webRequest API)**
   - 监听所有网络请求的响应头
   - 检查 `Content-Type` 是否包含流式标记：
     - `text/event-stream` (SSE)
     - `application/x-ndjson` (NDJSON)
     - `application/stream+json` (JSON Stream)
   - 能获取：`totalDuration`（从请求开始到完成的总耗时）
   - **优点**：可靠，能捕获所有类型的流式请求
   - **限制**：无法获取 TTFT 和 First Content Time

2. **content.js (页面级拦截)**
   - 拦截 `fetch()`、`XMLHttpRequest`、`EventSource` API
   - 监控流的读取过程，捕获首个 chunk
   - 能获取：`ttft`、`firstContentTime`、`totalDuration`
   - **优点**：能获取完整的三个时间指标
   - **限制**：某些网站使用特殊网络库或在特殊上下文（Service Worker）中发起请求，可能无法拦截

### 当前状态

- ✅ **background.js 监控正常工作**：能够识别流式请求并获取 Total Duration
- ⚠️ **content.js 拦截在某些网站无效**：部分网站（如 sea-labs.ai）使用了特殊的网络库，在页面加载时就保存了原生 API 的引用，导致拦截失效
- ✅ **数据结构已完善**：支持 `streamMetrics` 对象，能存储三个时间指标
- ✅ **统计页面已支持**：能正确显示流式请求，并计算各项百分位统计

### 已知问题和解决方案

**问题**：某些网站的流式请求只能获取 Total Duration，无法获取 TTFT 和 First Content Time

**原因**：
- 网站使用了打包后的网络库（如 axios），在 content script 注入之前就保存了原生 API 引用
- 或者请求在 Service Worker 等特殊上下文中发起

**当前解决方案**：
- background.js 的 webRequest API 作为兜底方案，确保至少能获取 Total Duration
- Total Duration 已经是衡量流式响应性能的重要指标

**未来改进方向**：
- 研究更早期的注入时机（如使用 chrome.scripting API 在文档加载前注入）
- 考虑使用 Manifest V3 的 declarativeNetRequest API
- 或者接受当前限制，将 Total Duration 作为主要指标

## Known Limitations

- 不监控图片、CSS、JS 等资源请求（可以修改代码添加）
- 耗时计算基于 webRequest API，可能不包括 DNS 查询和 SSL 握手时间
- Service Worker 可能被 Chrome 休眠，导致短暂的监控中断
- **流式监控的 content.js 拦截在某些网站无效**，只能获取 Total Duration（但这已经是重要指标）
- content.js 在所有 frame 中运行可能会有性能影响

## Debugging and Testing

### Debug Tools

访问 `debug.html` 页面（通过扩展弹窗打开）可以：
- 检查扩展状态和权限
- 查看和清空存储数据
- 测试 Chart.js 库是否正常工作
- 验证流式监控功能

### Stream Monitoring

流式请求监控的详细说明和测试方法，请参考 [STREAM_MONITORING.md](./STREAM_MONITORING.md)。

## Future Enhancements

可以考虑的功能扩展（详见 STREAM_MONITORING.md 的 "未来改进" 部分）：
- 支持 WebSocket 监控
- 支持按域名分组统计
- 添加性能告警功能（某 URL 耗时超过阈值时通知）
- 支持导入/导出配置
- 添加对比功能（对比不同时间段的性能）
- 记录完整流的总耗时和 token 吞吐率
