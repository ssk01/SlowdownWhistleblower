// 存储请求开始时间
const requestStartTimes = new Map();

console.log('Slowdown Whistleblower 已启动 - 为用户提供变慢证据');

// 🔄 启动时自动迁移配置
(async function migrateSettings() {
  try {
    const result = await chrome.storage.local.get(['settings']);
    let settings = result.settings || { retentionDays: 365, maxRecords: 100000000 };
    let needUpdate = false;

    // 迁移旧的保留时间配置
    if (settings.retentionDays === 7) {
      console.log('⬆️ 自动升级: 保留时间 7天 → 365天');
      settings.retentionDays = 365;
      needUpdate = true;
    }

    // 迁移旧的最大记录数配置
    if (settings.maxRecords === 10000 || settings.maxRecords === 100000) {
      console.log(`⬆️ 自动升级: 最大记录数 ${settings.maxRecords} → 100000000`);
      settings.maxRecords = 100000000;
      needUpdate = true;
    }

    if (!settings.maxRecords) {
      settings.maxRecords = 100000000;
      needUpdate = true;
    }

    if (needUpdate) {
      await chrome.storage.local.set({ settings });
      console.log('✅ 配置已自动迁移:', settings);
    }
  } catch (error) {
    console.error('配置迁移失败:', error);
  }
})();

// 去掉 URL 查询参数
function removeUrlParams(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.origin + urlObj.pathname;
  } catch (e) {
    return url; // 如果 URL 解析失败，返回原始 URL
  }
}

// 监听来自 content script 的消息
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'STREAM_METRICS') {
    // 保存流式请求的完整指标（新版本）
    saveStreamPerformanceData(message.data);
  } else if (message.type === 'STREAM_TTFT') {
    // 向后兼容：旧版本只有 TTFT
    saveStreamPerformanceData(message.data);
  } else if (message.type === 'STREAM_ERROR') {
    console.log('流式请求错误:', message.data.url);
  }
  return true;
});

// 监听请求开始
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.type === 'main_frame' || details.type === 'xmlhttprequest' || details.type === 'fetch') {
      requestStartTimes.set(details.requestId, {
        url: details.url,
        startTime: Date.now(),
        type: details.type
      });
    }
  },
  { urls: ["<all_urls>"] }
);

// 监听请求完成
chrome.webRequest.onCompleted.addListener(
  async (details) => {
    const startInfo = requestStartTimes.get(details.requestId);
    if (!startInfo) return;

    const duration = Date.now() - startInfo.startTime;
    requestStartTimes.delete(details.requestId);

    // 调试日志：检查是否是 chat 请求
    const isChatUrl = startInfo.url.includes('/api/chat');

    // 只通过响应头的 Content-Type 来判断是否是流式请求
    let isStream = false;

    if (isChatUrl) {
      console.log(`🔍 检查 chat 请求: ${startInfo.url}`);
      console.log(`  responseHeaders 存在: ${!!details.responseHeaders}`);
      if (details.responseHeaders) {
        console.log(`  响应头数量: ${details.responseHeaders.length}`);
        const contentType = details.responseHeaders.find(h =>
          h.name.toLowerCase() === 'content-type'
        );
        console.log(`  找到 Content-Type: ${!!contentType}`);
        if (contentType) {
          console.log(`  Content-Type 值: ${contentType.value}`);
        }
      }
    }

    if (details.responseHeaders) {
      const contentType = details.responseHeaders.find(h =>
        h.name.toLowerCase() === 'content-type'
      );
      if (contentType) {
        const value = contentType.value.toLowerCase();
        if (value.includes('text/event-stream') ||
            value.includes('application/x-ndjson') ||
            value.includes('application/stream+json')) {
          isStream = true;
          console.log(`🔄 检测到流式响应 (Content-Type: ${contentType.value}): ${startInfo.url}`);
        }
      }
    }

    // 保存性能数据
    await savePerformanceData({
      url: startInfo.url,
      duration: duration,
      timestamp: Date.now(),
      type: startInfo.type,
      statusCode: details.statusCode,
      isStream: isStream  // 根据响应头判断
    });
  },
  { urls: ["<all_urls>"] },
  ['responseHeaders']  // 需要访问响应头
);

// 监听请求错误
chrome.webRequest.onErrorOccurred.addListener(
  (details) => {
    requestStartTimes.delete(details.requestId);
  },
  { urls: ["<all_urls>"] }
);

// 保存性能数据到存储
async function savePerformanceData(data) {
  try {
    // 去掉 URL 查询参数
    data.url = removeUrlParams(data.url);

    // 获取当前存储的数据
    const result = await chrome.storage.local.get(['performanceData', 'settings']);
    const performanceData = result.performanceData || [];
    const settings = result.settings || { retentionDays: 365, maxRecords: 100000000 };

    // 如果被标记为流式请求，添加 streamMetrics 结构
    if (data.isStream) {
      data.type = 'stream';
      // background 只能获取总耗时，无法区分 TTFT/FirstContent/Total
      // 将 duration 作为近似的总耗时
      data.streamMetrics = {
        ttft: null,  // background 无法获取
        firstContentTime: null,  // background 无法获取
        totalDuration: data.duration  // 使用总耗时
      };
      console.log(`💾 保存流式请求 (来自 background): ${data.url} - ${data.duration}ms`);
    }

    // 添加新数据
    performanceData.push(data);

    // 清理过期数据
    const cutoffTime = Date.now() - (settings.retentionDays * 24 * 60 * 60 * 1000);
    const cleanedData = performanceData.filter(item => item.timestamp > cutoffTime);

    // 限制数据量，使用配置的最大记录数
    const maxRecords = settings.maxRecords || 100000;
    const limitedData = cleanedData.slice(-maxRecords);

    // 保存到存储
    await chrome.storage.local.set({ performanceData: limitedData });

    // 每保存100条数据输出一次日志
    if (limitedData.length % 100 === 0) {
      console.log(`已保存 ${limitedData.length} 条性能数据`);
    }
  } catch (error) {
    console.error('保存性能数据失败:', error);
  }
}

// 定期清理过期数据（每小时执行一次）
chrome.alarms.create('cleanupData', { periodInMinutes: 60 });

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === 'cleanupData') {
    const result = await chrome.storage.local.get(['performanceData', 'settings']);
    const performanceData = result.performanceData || [];
    const settings = result.settings || { retentionDays: 365, maxRecords: 100000000 };

    const cutoffTime = Date.now() - (settings.retentionDays * 24 * 60 * 60 * 1000);
    const cleanedData = performanceData.filter(item => item.timestamp > cutoffTime);

    // 应用最大记录数限制
    const maxRecords = settings.maxRecords || 100000;
    const limitedData = cleanedData.slice(-maxRecords);

    await chrome.storage.local.set({ performanceData: limitedData });
  }
});

// 保存流式请求性能数据
async function saveStreamPerformanceData(data) {
  try {
    // 获取当前存储的数据
    const result = await chrome.storage.local.get(['performanceData', 'settings']);
    const performanceData = result.performanceData || [];
    const settings = result.settings || { retentionDays: 365, maxRecords: 100000000 };

    // 构建数据记录
    const record = {
      url: removeUrlParams(data.url),  // 去掉 URL 查询参数
      timestamp: data.timestamp,
      type: 'stream',       // 标记为流式请求
      isStream: true,
      firstChunkSize: data.firstChunkSize || 0
    };

    // 判断是新格式还是旧格式
    if (data.streamMetrics) {
      // 新格式：包含完整的三个指标
      record.streamMetrics = {
        ttft: data.streamMetrics.ttft,
        firstContentTime: data.streamMetrics.firstContentTime,
        totalDuration: data.streamMetrics.totalDuration
      };
      // duration 字段使用 firstContentTime（用户最关心的指标）
      // 如果 firstContentTime 为 null，则使用 ttft，再没有则使用 totalDuration
      record.duration = data.streamMetrics.firstContentTime || data.streamMetrics.ttft || data.streamMetrics.totalDuration || 0;
    } else if (data.ttft) {
      // 旧格式：只有 TTFT（向后兼容）
      record.duration = data.ttft;
      record.ttft = data.ttft;
      record.streamMetrics = {
        ttft: data.ttft,
        firstContentTime: null,
        totalDuration: null
      };
    }

    // 添加新数据
    performanceData.push(record);

    // 清理过期数据
    const cutoffTime = Date.now() - (settings.retentionDays * 24 * 60 * 60 * 1000);
    const cleanedData = performanceData.filter(item => item.timestamp > cutoffTime);

    // 限制数据量，使用配置的最大记录数
    const maxRecords = settings.maxRecords || 100000;
    const limitedData = cleanedData.slice(-maxRecords);

    // 保存到存储
    await chrome.storage.local.set({ performanceData: limitedData });

    if (data.streamMetrics) {
      console.log(`保存流式请求 - TTFT: ${data.streamMetrics.ttft}ms, First Content: ${data.streamMetrics.firstContentTime}ms, Total: ${data.streamMetrics.totalDuration}ms - ${data.url}`);
    } else {
      console.log(`保存流式请求 TTFT: ${data.url} - ${data.ttft}ms`);
    }
  } catch (error) {
    console.error('保存流式性能数据失败:', error);
  }
}
