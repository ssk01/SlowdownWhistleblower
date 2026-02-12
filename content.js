// Content Script: 拦截流式请求，监控首 token 时间

(function() {
  'use strict';

  const isTopFrame = window === window.top;
  const frameInfo = isTopFrame ? '(主 frame)' : '(iframe)';
  console.log(`[Chrome Stats] Content script loaded ${frameInfo}`, {
    location: window.location.href,
    isTopFrame: isTopFrame,
    hasXMLHttpRequest: typeof XMLHttpRequest !== 'undefined'
  });

  // 拦截 fetch API
  const originalFetch = window.fetch;
  window.fetch = async function(...args) {
    const [resource, config] = args;
    const url = typeof resource === 'string' ? resource : (resource.url || resource);
    const startTime = Date.now();

    try {
      const response = await originalFetch.apply(this, args);

      // 只监控流式响应
      const contentType = response.headers.get('content-type');
      console.log(`[Chrome Stats] Fetch: ${url}, Content-Type: ${contentType}`);

      if (contentType && (contentType.includes('text/event-stream') || contentType.includes('application/x-ndjson') || contentType.includes('stream'))) {
        console.log(`[Chrome Stats] 检测到流式响应: ${url}`);

        // 包装 response.body 以监控第一个 chunk
        const originalBody = response.body;
        if (originalBody) {
          const originalGetReader = originalBody.getReader.bind(originalBody);
          let readerCalled = false;

          originalBody.getReader = function() {
            if (!readerCalled) {
              readerCalled = true;
              const reader = originalGetReader();
              return wrapReader(reader, url, startTime);
            }
            return originalGetReader();
          };
        }
      }

      return response;
    } catch (error) {
      throw error;
    }
  };

  // 拦截 EventSource
  const OriginalEventSource = window.EventSource;
  window.EventSource = function(url, config) {
    const startTime = Date.now();
    const eventSource = new OriginalEventSource(url, config);

    let firstTokenReceived = false;

    // 监听第一条消息
    const messageHandler = (event) => {
      if (!firstTokenReceived && event.data) {
        firstTokenReceived = true;
        const ttft = Date.now() - startTime;

        // 发送首 token 时间到 background
        chrome.runtime.sendMessage({
          type: 'STREAM_TTFT',
          data: {
            url: url,
            ttft: ttft,
            timestamp: Date.now()
          }
        });
      }
    };

    eventSource.addEventListener('message', messageHandler);

    // 监听错误
    eventSource.addEventListener('error', () => {
      if (!firstTokenReceived) {
        // 流式请求失败
        chrome.runtime.sendMessage({
          type: 'STREAM_ERROR',
          data: {
            url: url,
            timestamp: Date.now()
          }
        });
      }
    });

    return eventSource;
  };

  // 包装 Reader 以监控三个时间指标
  function wrapReader(reader, url, startTime) {
    const originalRead = reader.read.bind(reader);
    const decoder = new TextDecoder();

    let ttft = null;              // 首个 chunk 时间
    let firstContentTime = null;  // 首个包含 content 的 chunk 时间
    let totalDuration = null;     // 流完成总耗时
    let dataSent = false;         // 防止重复发送
    let firstChunkSize = 0;

    // 包装 read 方法
    reader.read = async function() {
      const result = await originalRead();

      // 1. TTFT - 第一个非空 chunk
      if (!ttft && !result.done && result.value && result.value.length > 0) {
        ttft = Date.now() - startTime;
        firstChunkSize = result.value.length;
        console.log(`[Chrome Stats] TTFT: ${ttft}ms (${firstChunkSize} 字节)`);
      }

      // 2. First Content Time - 第一个包含 content 字段的 chunk
      if (!firstContentTime && !result.done && result.value && result.value.length > 0) {
        const text = decoder.decode(result.value, { stream: true });

        // 检测是否包含 content 字段（SSE JSON 格式）
        // 例如: {"delta":{"content":"..."}} 或 "content": "..."
        if (text.includes('"content"') && text.includes('"delta"')) {
          // 进一步验证是否真的有内容，而不是空的 content
          const contentMatch = text.match(/"content"\s*:\s*"([^"]*)"/);
          if (contentMatch && contentMatch[1].length > 0) {
            firstContentTime = Date.now() - startTime;
            console.log(`[Chrome Stats] First Content Time: ${firstContentTime}ms`);
            console.log(`[Chrome Stats] Content preview:`, contentMatch[1].substring(0, 50));
          }
        }
      }

      // 3. Total Duration - 流结束
      if (result.done && !dataSent) {
        totalDuration = Date.now() - startTime;
        dataSent = true;

        console.log(`[Chrome Stats] Total Duration: ${totalDuration}ms`);
        console.log(`[Chrome Stats] 流式请求完成 - TTFT: ${ttft}ms, First Content: ${firstContentTime}ms, Total: ${totalDuration}ms`);

        // 发送完整的流式指标
        chrome.runtime.sendMessage({
          type: 'STREAM_METRICS',
          data: {
            url: url,
            timestamp: Date.now(),
            streamMetrics: {
              ttft: ttft,
              firstContentTime: firstContentTime,
              totalDuration: totalDuration
            },
            firstChunkSize: firstChunkSize
          }
        }).catch(err => {
          console.error('[Chrome Stats] 发送消息失败:', err);
        });
      }

      return result;
    };

    return reader;
  }

  // 拦截 XMLHttpRequest.prototype (最底层的拦截方式)
  // 即使网站保存了 XMLHttpRequest 的引用，也能拦截到
  const XHRProto = XMLHttpRequest.prototype;
  const originalOpen = XHRProto.open;
  const originalSend = XHRProto.send;

  // 用于存储每个 XHR 实例的状态
  const xhrStates = new WeakMap();

  // 拦截 open 方法
  XHRProto.open = function(method, url, ...args) {
    const state = {
      url: url,
      method: method,
      startTime: 0,
      ttft: null,
      firstContentTime: null,
      totalDuration: null,
      firstChunkReceived: false,
      isStreamRequest: false
    };
    xhrStates.set(this, state);

    // 调试日志
    if (url.includes('/api/')) {
      console.log(`[Chrome Stats] XHR.open 拦截: ${method} ${url}`);
    }

    return originalOpen.apply(this, [method, url, ...args]);
  };

  // 拦截 send 方法
  XHRProto.send = function(...args) {
    const state = xhrStates.get(this);
    if (!state) {
      return originalSend.apply(this, args);
    }

    state.startTime = Date.now();
    const xhr = this;

    // 监听 readyState 变化
    const originalOnReadyStateChange = xhr.onreadystatechange;
    xhr.onreadystatechange = function(event) {
      const state = xhrStates.get(xhr);
      if (!state) {
        if (originalOnReadyStateChange) {
          return originalOnReadyStateChange.apply(this, arguments);
        }
        return;
      }

      // readyState === 2: HEADERS_RECEIVED
      if (xhr.readyState === 2) {
        const contentType = xhr.getResponseHeader('content-type');
        if (contentType && (
          contentType.includes('text/event-stream') ||
          contentType.includes('application/x-ndjson') ||
          contentType.includes('stream')
        )) {
          state.isStreamRequest = true;
          console.log(`[Chrome Stats] XHR 检测到流式响应: ${state.url}`);
        }
      }

      // readyState === 3: LOADING (接收数据中)
      if (xhr.readyState === 3 && state.isStreamRequest && !state.firstChunkReceived) {
        state.firstChunkReceived = true;
        state.ttft = Date.now() - state.startTime;
        console.log(`[Chrome Stats] XHR TTFT: ${state.ttft}ms`);

        // 尝试检测第一个 content
        try {
          const text = xhr.responseText;
          if (text && text.includes('"content"') && text.includes('"delta"')) {
            const contentMatch = text.match(/"content"\s*:\s*"([^"]*)"/);
            if (contentMatch && contentMatch[1].length > 0) {
              state.firstContentTime = Date.now() - state.startTime;
              console.log(`[Chrome Stats] XHR First Content Time: ${state.firstContentTime}ms`);
            }
          }
        } catch (e) {
          // 可能无法读取 responseText
        }
      }

      // readyState === 4: DONE (完成)
      if (xhr.readyState === 4 && state.isStreamRequest) {
        state.totalDuration = Date.now() - state.startTime;
        console.log(`[Chrome Stats] XHR Total Duration: ${state.totalDuration}ms`);

        // 如果之前没有检测到 firstContentTime，再尝试一次
        if (!state.firstContentTime && xhr.responseText) {
          try {
            const text = xhr.responseText;
            if (text.includes('"content"') && text.includes('"delta"')) {
              const contentMatch = text.match(/"content"\s*:\s*"([^"]*)"/);
              if (contentMatch && contentMatch[1].length > 0) {
                state.firstContentTime = Date.now() - state.startTime;
                console.log(`[Chrome Stats] XHR First Content Time (final): ${state.firstContentTime}ms`);
              }
            }
          } catch (e) {
            // ignore
          }
        }

        // 发送完整的流式指标
        chrome.runtime.sendMessage({
          type: 'STREAM_METRICS',
          data: {
            url: state.url,
            timestamp: Date.now(),
            streamMetrics: {
              ttft: state.ttft,
              firstContentTime: state.firstContentTime,
              totalDuration: state.totalDuration
            }
          }
        }).catch(err => {
          console.error('[Chrome Stats] XHR 发送消息失败:', err);
        });
      }

      // 调用原始的 onreadystatechange
      if (originalOnReadyStateChange) {
        return originalOnReadyStateChange.apply(this, arguments);
      }
    };

    // 监听 progress 事件（更可靠的获取首个数据块）
    xhr.addEventListener('progress', function(event) {
      const state = xhrStates.get(xhr);
      if (state && state.isStreamRequest && !state.ttft) {
        state.ttft = Date.now() - state.startTime;
        console.log(`[Chrome Stats] XHR TTFT (via progress): ${state.ttft}ms`);
      }
    });

    return originalSend.apply(this, args);
  };

  console.log('[Chrome Stats] 流式监控已注入 ✓ (包含 XHR Prototype 拦截)');

  // 提供一个测试函数
  window.__testChromeStatsXHR = function() {
    console.log('[Test] 开始测试 XHR 拦截...');
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'https://sea-labs.ai/api/chat');
    xhr.send();
    console.log('[Test] XHR 已发送');
  };
})();
