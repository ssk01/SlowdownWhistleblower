// 全局变量
let performanceData = [];
let settings = { retentionDays: 365, maxRecords: 100000000 };
let detailChart = null;  // 详情图表实例

// 初始化
document.addEventListener('DOMContentLoaded', async () => {
  await loadData();
  await loadSettings();
  setupEventListeners();
  updateStats();
});

// 加载数据
async function loadData() {
  try {
    const result = await chrome.storage.local.get(['performanceData']);
    performanceData = result.performanceData || [];
    console.log(`加载了 ${performanceData.length} 条性能数据`);
  } catch (error) {
    console.error('加载数据失败:', error);
    performanceData = [];
  }
}

// 加载设置
async function loadSettings() {
  try {
    const result = await chrome.storage.local.get(['settings']);
    settings = result.settings || { retentionDays: 365, maxRecords: 100000000 };

    // 🔄 自动迁移旧配置到新默认值
    let needUpdate = false;

    // 如果是旧的默认值（7天），自动升级为新默认值（365天）
    if (settings.retentionDays === 7) {
      console.log('检测到旧的保留时间配置(7天)，自动升级为365天');
      settings.retentionDays = 365;
      needUpdate = true;
    }

    // 如果是旧的默认值（10000 或 100000），自动升级为新默认值（100000000）
    if (settings.maxRecords === 10000 || settings.maxRecords === 100000) {
      console.log(`检测到旧的最大记录数配置(${settings.maxRecords})，自动升级为100000000`);
      settings.maxRecords = 100000000;
      needUpdate = true;
    }

    // 如果没有 maxRecords 字段（旧版本），添加默认值
    if (!settings.maxRecords) {
      settings.maxRecords = 100000000;
      needUpdate = true;
    }

    // 如果配置被更新，保存到存储
    if (needUpdate) {
      await chrome.storage.local.set({ settings });
      console.log('✅ 配置已自动迁移到新版本:', settings);
    }

    // 更新界面
    document.getElementById('retentionDays').value = settings.retentionDays;
    document.getElementById('maxRecords').value = settings.maxRecords;
  } catch (error) {
    console.error('加载设置失败:', error);
  }
}

// 设置事件监听
function setupEventListeners() {
  document.getElementById('retentionDays').addEventListener('change', async (e) => {
    settings.retentionDays = parseInt(e.target.value);
    await chrome.storage.local.set({ settings });
    alert('设置已保存！数据将在下次清理时应用新的保留时间。');
  });

  document.getElementById('maxRecords').addEventListener('change', async (e) => {
    settings.maxRecords = parseInt(e.target.value);
    await chrome.storage.local.set({ settings });
    alert('设置已保存！最大记录数限制将在新数据到达时应用。');
  });

  document.getElementById('clearData').addEventListener('click', async () => {
    if (confirm('确定要清空所有数据吗？此操作不可恢复。')) {
      await chrome.storage.local.set({ performanceData: [] });
      performanceData = [];
      updateStats();
      alert('数据已清空！');
    }
  });

  document.getElementById('exportData').addEventListener('click', exportData);
  document.getElementById('showAllUrls').addEventListener('click', showAllUrls);
  document.getElementById('resetSettings').addEventListener('click', resetSettings);
  document.getElementById('urlFilter').addEventListener('input', updateStats);
  document.getElementById('timeFilter').addEventListener('change', updateStats);
  document.getElementById('sortBy').addEventListener('change', updateStats);
  document.getElementById('ignoreQuery').addEventListener('change', updateStats);

  // 详情按钮事件委托（在表格级别绑定一次）
  document.getElementById('statsTableBody').addEventListener('click', (e) => {
    if (e.target.classList.contains('view-details')) {
      const url = e.target.dataset.url;
      showUrlDetails(url);
    }
  });

  // 模态窗口事件
  const modal = document.getElementById('detailModal');
  const closeBtn = modal.querySelector('.close');
  const closeModalBtn = document.getElementById('closeModal');
  const copyBtn = document.getElementById('copyDetails');

  const closeModal = () => {
    modal.classList.remove('show');
    // 销毁图表释放资源
    if (detailChart) {
      detailChart.destroy();
      detailChart = null;
    }
  };

  closeBtn.addEventListener('click', closeModal);
  closeModalBtn.addEventListener('click', closeModal);

  // 点击模态窗口外部关闭
  modal.addEventListener('click', (e) => {
    if (e.target === modal) {
      closeModal();
    }
  });

  // 复制详情
  copyBtn.addEventListener('click', async () => {
    const details = modal.dataset.details;
    try {
      await navigator.clipboard.writeText(details);
      copyBtn.textContent = '已复制！';
      setTimeout(() => {
        copyBtn.textContent = '复制详情';
      }, 2000);
    } catch (error) {
      alert('复制失败，请手动选择文本复制');
    }
  });
}

// 更新统计信息
function updateStats() {
  const urlFilter = document.getElementById('urlFilter').value.toLowerCase();
  const timeFilter = document.getElementById('timeFilter').value;
  const sortBy = document.getElementById('sortBy').value;

  // 过滤数据
  let filteredData = performanceData;

  // 时间过滤
  if (timeFilter !== 'all') {
    const cutoffTime = Date.now() - (parseInt(timeFilter) * 60 * 60 * 1000);
    filteredData = filteredData.filter(item => item.timestamp > cutoffTime);
  }

  // URL 过滤
  if (urlFilter) {
    filteredData = filteredData.filter(item => item.url.toLowerCase().includes(urlFilter));
  }

  // 按 URL 分组统计
  const urlStats = groupByUrl(filteredData);

  // 排序
  const sortedStats = sortStats(urlStats, sortBy);

  // 更新概览
  updateSummary(filteredData, urlStats);

  // 更新表格
  updateTable(sortedStats);
}

// 移除 URL 查询参数
function removeQueryParams(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.origin + urlObj.pathname;
  } catch (e) {
    // 如果 URL 解析失败，返回原 URL
    const questionMarkIndex = url.indexOf('?');
    return questionMarkIndex > -1 ? url.substring(0, questionMarkIndex) : url;
  }
}

// 按 URL 分组
function groupByUrl(data) {
  const grouped = {};
  const ignoreQuery = document.getElementById('ignoreQuery').checked;

  data.forEach(item => {
    const originalUrl = item.url;
    // 根据设置决定是否去掉查询参数
    const groupKey = ignoreQuery ? removeQueryParams(originalUrl) : originalUrl;

    if (!grouped[groupKey]) {
      grouped[groupKey] = {
        url: groupKey,
        originalUrls: new Set(),
        records: [],  // 保存完整记录用于详细统计
        timestamps: [],
        types: [],
        isStream: false,
        streamCount: 0
      };
    }
    grouped[groupKey].originalUrls.add(originalUrl);
    grouped[groupKey].records.push(item);
    grouped[groupKey].timestamps.push(item.timestamp);
    grouped[groupKey].types.push(item.type);

    // 检测是否是流式请求
    if (item.isStream || item.type === 'stream') {
      grouped[groupKey].isStream = true;
      grouped[groupKey].streamCount++;
    }
  });

  // 计算统计值
  return Object.values(grouped).map(group => {
    const result = {
      url: group.url,
      originalUrlCount: group.originalUrls.size,
      requestCount: group.records.length,
      lastRequestTime: Math.max(...group.timestamps),
      types: [...new Set(group.types)],
      isStream: group.isStream,
      streamCount: group.streamCount,
      records: group.records  // 保留原始记录供详情页使用
    };

    // 如果是流式请求，分别统计三个指标
    if (group.isStream) {
      const ttfts = [];
      const firstContentTimes = [];
      const totalDurations = [];

      group.records.forEach(item => {
        if (item.streamMetrics) {
          // 使用 0 代替 null（老数据兼容）
          if (item.streamMetrics.ttft != null) ttfts.push(item.streamMetrics.ttft);
          if (item.streamMetrics.firstContentTime != null) firstContentTimes.push(item.streamMetrics.firstContentTime);
          if (item.streamMetrics.totalDuration != null) totalDurations.push(item.streamMetrics.totalDuration);
        } else {
          // 老数据：没有 streamMetrics 字段，使用 duration 作为 totalDuration
          if (item.duration != null) {
            totalDurations.push(item.duration);
          }
        }
      });

      result.streamMetrics = {
        ttft: calculateStats(ttfts),
        firstContentTime: calculateStats(firstContentTimes),
        totalDuration: calculateStats(totalDurations)
      };

      // 主显示指标：优先使用 totalDuration（最可靠），其次 firstContentTime，最后 ttft
      let mainMetric = totalDurations;
      if (mainMetric.length === 0) mainMetric = firstContentTimes;
      if (mainMetric.length === 0) mainMetric = ttfts;

      result.median = getMedian(mainMetric);
      result.p50 = getP50(mainMetric);
      result.p90 = getPercentile(mainMetric, 90);
      result.p99 = getPercentile(mainMetric, 99);
    } else {
      // 普通请求
      const durations = group.records.map(r => r.duration);
      result.median = getMedian(durations);
      result.p50 = getP50(durations);
      result.p90 = getPercentile(durations, 90);
      result.p99 = getPercentile(durations, 99);
    }

    return result;
  });
}

// 计算统计数据（平均值、最小值、最大值、百分位数）
function calculateStats(values) {
  if (values.length === 0) {
    return {
      count: 0,
      avg: 0,
      min: 0,
      max: 0,
      p50: 0,
      p90: 0,
      p95: 0,
      p99: 0
    };
  }

  const sorted = [...values].sort((a, b) => a - b);
  return {
    count: values.length,
    avg: Math.round(values.reduce((a, b) => a + b, 0) / values.length),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    p50: getPercentile(values, 50),
    p90: getPercentile(values, 90),
    p95: getPercentile(values, 95),
    p99: getPercentile(values, 99)
  };
}

// 排序统计数据
function sortStats(stats, sortBy) {
  return stats.sort((a, b) => {
    switch (sortBy) {
      case 'requestCount':
        return b.requestCount - a.requestCount;
      case 'median':
        return b.median - a.median;
      case 'p50':
        return b.p50 - a.p50;
      case 'p90':
        return b.p90 - a.p90;
      case 'p99':
        return b.p99 - a.p99;
      default:
        return 0;
    }
  });
}

// 更新概览信息
function updateSummary(data, urlStats) {
  document.getElementById('totalRequests').textContent = data.length.toLocaleString();

  // 计算唯一域名数量
  const uniqueDomains = new Set();
  urlStats.forEach(stat => {
    try {
      const url = new URL(stat.url);
      uniqueDomains.add(url.hostname);
    } catch (e) {
      // 忽略无效 URL
    }
  });
  document.getElementById('totalDomains').textContent = uniqueDomains.size.toLocaleString();

  // 显示 URL 数量
  document.getElementById('totalUrls').textContent = urlStats.length.toLocaleString();

  if (data.length > 0) {
    const allDurations = data.map(item => item.duration);
    const medianDuration = getMedian(allDurations);
    document.getElementById('medianDuration').textContent = `${medianDuration} ms`;

    const timestamps = data.map(item => item.timestamp);
    const minTime = new Date(Math.min(...timestamps));
    const maxTime = new Date(Math.max(...timestamps));
    document.getElementById('dateRange').textContent =
      `${formatDate(minTime)} - ${formatDate(maxTime)}`;
  } else {
    document.getElementById('medianDuration').textContent = '0 ms';
    document.getElementById('dateRange').textContent = '-';
  }
}

// 更新表格
function updateTable(stats) {
  const tbody = document.getElementById('statsTableBody');
  const ignoreQuery = document.getElementById('ignoreQuery').checked;

  if (stats.length === 0) {
    tbody.innerHTML = '<tr><td colspan="8" class="loading">没有数据</td></tr>';
    return;
  }

  tbody.innerHTML = stats.slice(0, 100).map(stat => {
    // 如果忽略查询参数且有多个原始 URL，显示数量标记
    const urlVariants = ignoreQuery && stat.originalUrlCount > 1
      ? ` <span style="color: #7f8c8d; font-size: 11px;">(${stat.originalUrlCount}个变体)</span>`
      : '';

    // 请求类型标记
    let typeLabel = '普通';
    let typeStyle = 'color: #95a5a6;';
    if (stat.isStream) {
      typeLabel = '🔄 流式';
      typeStyle = 'color: #3498db; font-weight: 600;';
      if (stat.streamCount < stat.requestCount) {
        typeLabel = `🔄 混合 (${stat.streamCount}/${stat.requestCount})`;
      }
    }

    // 耗时标签和提示
    let durationLabel, durationTooltip;
    if (stat.isStream) {
      durationLabel = 'First Content';
      durationTooltip = '首个内容时间（点击详情查看完整指标）';
    } else {
      durationLabel = '耗时';
      durationTooltip = '请求耗时';
    }

    return `
    <tr>
      <td class="url" title="${escapeHtml(stat.url)}">${escapeHtml(truncateUrl(stat.url))}${urlVariants}</td>
      <td style="${typeStyle}">${typeLabel}</td>
      <td>${stat.requestCount}</td>
      <td class="duration ${getDurationClass(stat.median)}" title="${durationTooltip} - 中位数">${stat.median} ms</td>
      <td class="duration ${getDurationClass(stat.p50)}" title="${durationTooltip} - P50">${stat.p50} ms</td>
      <td class="duration ${getDurationClass(stat.p90)}" title="${durationTooltip} - P90">${stat.p90} ms</td>
      <td class="duration ${getDurationClass(stat.p99)}" title="${durationTooltip} - P99">${stat.p99} ms</td>
      <td>${formatDateTime(new Date(stat.lastRequestTime))}</td>
      <td>
        <button class="view-details" data-url="${stat.url}">详情</button>
      </td>
    </tr>
  `;
  }).join('');

  if (stats.length > 100) {
    tbody.innerHTML += `
      <tr>
        <td colspan="8" style="text-align: center; padding: 20px; color: #7f8c8d;">
          只显示前 100 条结果，请使用过滤器缩小范围
        </td>
      </tr>
    `;
  }
}

// 显示 URL 详情
function showUrlDetails(url) {
  console.log('=== showUrlDetails 被调用 ===');
  console.log('传入的 URL:', url);

  const ignoreQuery = document.getElementById('ignoreQuery').checked;

  // 根据是否忽略查询参数来过滤数据
  let urlData;
  if (ignoreQuery) {
    urlData = performanceData.filter(item => removeQueryParams(item.url) === url);
  } else {
    urlData = performanceData.filter(item => item.url === url);
  }

  if (urlData.length === 0) {
    alert('没有找到该 URL 的数据');
    return;
  }

  const timestamps = urlData.map(d => d.timestamp);
  const uniqueUrls = [...new Set(urlData.map(d => d.url))];

  // 检测是否是流式请求
  const isStream = urlData.some(d => d.isStream || d.type === 'stream');

  let details = `URL: ${url}\n`;
  if (ignoreQuery && uniqueUrls.length > 1) {
    details += `URL 变体数量: ${uniqueUrls.length}\n`;
    details += `\n原始 URL 列表:\n`;
    uniqueUrls.slice(0, 10).forEach((originalUrl, index) => {
      const count = urlData.filter(d => d.url === originalUrl).length;
      details += `  ${index + 1}. ${originalUrl} (${count}次)\n`;
    });
    if (uniqueUrls.length > 10) {
      details += `  ... 还有 ${uniqueUrls.length - 10} 个变体\n`;
    }
    details += `\n`;
  }

  details += `总请求数: ${urlData.length}\n`;
  details += `时间范围: ${formatDateTime(new Date(Math.min(...timestamps)))} - ${formatDateTime(new Date(Math.max(...timestamps)))}\n\n`;

  // 如果是流式请求，显示三个指标的统计
  if (isStream) {
    details += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
    details += `🔄 流式请求性能统计\n`;
    details += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n\n`;

    const ttfts = [];
    const firstContentTimes = [];
    const totalDurations = [];

    urlData.forEach(item => {
      if (item.streamMetrics) {
        if (item.streamMetrics.ttft != null) ttfts.push(item.streamMetrics.ttft);
        if (item.streamMetrics.firstContentTime != null) firstContentTimes.push(item.streamMetrics.firstContentTime);
        if (item.streamMetrics.totalDuration != null) totalDurations.push(item.streamMetrics.totalDuration);
      }
    });

    // TTFT 统计
    if (ttfts.length > 0) {
      const stats = calculateStats(ttfts);
      details += `【TTFT - 首个响应时间】\n`;
      details += `  样本数: ${stats.count}\n`;
      details += `  平均值: ${stats.avg} ms\n`;
      details += `  P50: ${stats.p50} ms\n`;
      details += `  P90: ${stats.p90} ms\n`;
      details += `  P95: ${stats.p95} ms\n`;
      details += `  P99: ${stats.p99} ms\n`;
      details += `  最小值: ${stats.min} ms\n`;
      details += `  最大值: ${stats.max} ms\n\n`;
    }

    // First Content Time 统计
    if (firstContentTimes.length > 0) {
      const stats = calculateStats(firstContentTimes);
      details += `【First Content Time - 首个内容时间】\n`;
      details += `  样本数: ${stats.count}\n`;
      details += `  平均值: ${stats.avg} ms\n`;
      details += `  P50: ${stats.p50} ms\n`;
      details += `  P90: ${stats.p90} ms\n`;
      details += `  P95: ${stats.p95} ms\n`;
      details += `  P99: ${stats.p99} ms\n`;
      details += `  最小值: ${stats.min} ms\n`;
      details += `  最大值: ${stats.max} ms\n\n`;
    }

    // Total Duration 统计
    if (totalDurations.length > 0) {
      const stats = calculateStats(totalDurations);
      details += `【Total Duration - 完整流耗时】\n`;
      details += `  样本数: ${stats.count}\n`;
      details += `  平均值: ${stats.avg} ms\n`;
      details += `  P50: ${stats.p50} ms\n`;
      details += `  P90: ${stats.p90} ms\n`;
      details += `  P95: ${stats.p95} ms\n`;
      details += `  P99: ${stats.p99} ms\n`;
      details += `  最小值: ${stats.min} ms\n`;
      details += `  最大值: ${stats.max} ms\n`;
    }
  } else {
    // 普通请求统计
    const durations = urlData.map(d => d.duration);
    details += `【请求耗时统计】\n`;
    details += `  中位数: ${getMedian(durations)} ms\n`;
    details += `  P50 (去异常值): ${getP50(durations)} ms\n`;
    details += `  P90: ${getPercentile(durations, 90)} ms\n`;
    details += `  P99: ${getPercentile(durations, 99)} ms\n`;
    details += `  最小耗时: ${Math.min(...durations)} ms\n`;
    details += `  最大耗时: ${Math.max(...durations)} ms\n`;
  }

  // 显示模态窗口
  const modal = document.getElementById('detailModal');
  const detailContent = document.getElementById('detailContent');
  detailContent.textContent = details;
  modal.classList.add('show');
  modal.dataset.details = details;

  // 绘制图表
  setTimeout(() => {
    drawDetailChart(urlData, isStream);
  }, 100);
}

// 绘制详情图表
function drawDetailChart(urlData, isStream = false) {
  console.log('=== 开始绘制图表 ===');
  console.log('urlData:', urlData, 'isStream:', isStream);

  // 销毁旧图表
  if (detailChart) {
    detailChart.destroy();
    detailChart = null;
  }

  if (!urlData || urlData.length === 0) {
    console.warn('没有数据可以绘制图表');
    document.getElementById('chartSection').innerHTML = '<p style="color: #e74c3c; padding: 20px;">暂无足够数据绘制图表</p>';
    return;
  }

  const ctx = document.getElementById('detailChart');
  if (!ctx || typeof Chart === 'undefined') {
    console.error('Chart.js 未加载或无法找到 canvas');
    return;
  }

  // 按时间排序
  const sortedData = urlData.sort((a, b) => a.timestamp - b.timestamp);

  let datasets = [];

  if (isStream) {
    // 流式请求：绘制三条线
    const ttftData = [];
    const firstContentData = [];
    const totalData = [];

    sortedData.forEach(item => {
      if (item.streamMetrics) {
        if (item.streamMetrics.ttft != null) {
          ttftData.push({ x: item.timestamp, y: item.streamMetrics.ttft });
        }
        if (item.streamMetrics.firstContentTime != null) {
          firstContentData.push({ x: item.timestamp, y: item.streamMetrics.firstContentTime });
        }
        if (item.streamMetrics.totalDuration != null) {
          totalData.push({ x: item.timestamp, y: item.streamMetrics.totalDuration });
        }
      }
    });

    if (ttftData.length > 0) {
      datasets.push({
        label: 'TTFT (首个响应)',
        data: ttftData,
        borderColor: 'rgba(52, 152, 219, 0.8)',
        backgroundColor: 'rgba(52, 152, 219, 0.1)',
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        tension: 0.1,
        fill: false
      });
    }

    if (firstContentData.length > 0) {
      datasets.push({
        label: 'First Content (首个内容)',
        data: firstContentData,
        borderColor: 'rgba(46, 204, 113, 0.8)',
        backgroundColor: 'rgba(46, 204, 113, 0.1)',
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        tension: 0.1,
        fill: false
      });
    }

    if (totalData.length > 0) {
      datasets.push({
        label: 'Total Duration (完整流)',
        data: totalData,
        borderColor: 'rgba(231, 76, 60, 0.8)',
        backgroundColor: 'rgba(231, 76, 60, 0.1)',
        borderWidth: 2,
        pointRadius: 3,
        pointHoverRadius: 5,
        tension: 0.1,
        fill: false
      });
    }
  } else {
    // 普通请求：只绘制一条线
    const chartData = sortedData.map(item => ({
      x: item.timestamp,
      y: item.duration
    }));

    datasets.push({
      label: '请求耗时',
      data: chartData,
      borderColor: 'rgba(52, 152, 219, 0.8)',
      backgroundColor: 'rgba(52, 152, 219, 0.1)',
      borderWidth: 2,
      pointRadius: 3,
      pointHoverRadius: 5,
      tension: 0.1,
      fill: true
    });

    // 添加移动平均线
    if (sortedData.length >= 3) {
      const movingAvgData = calculateMovingAverage(sortedData.map(d => d.duration), Math.min(5, sortedData.length));
      const movingAvgChartData = sortedData.map((item, index) => ({
        x: item.timestamp,
        y: movingAvgData[index]
      }));

      datasets.push({
        label: '移动平均',
        data: movingAvgChartData,
        borderColor: 'rgba(231, 76, 60, 0.8)',
        backgroundColor: 'transparent',
        borderWidth: 2,
        pointRadius: 0,
        tension: 0.4
      });
    }
  }

  try {
    detailChart = new Chart(ctx, {
      type: 'line',
      data: { datasets },
      options: {
        responsive: true,
        maintainAspectRatio: true,
        aspectRatio: 2.5,
        interaction: {
          intersect: false,
          mode: 'index'
        },
        plugins: {
          legend: {
            display: true,
            position: 'top'
          },
          tooltip: {
            callbacks: {
              title: function(context) {
                return new Date(context[0].parsed.x).toLocaleString('zh-CN');
              },
              label: function(context) {
                return context.dataset.label + ': ' + Math.round(context.parsed.y) + ' ms';
              }
            }
          }
        },
        scales: {
          x: {
            type: 'time',
            title: {
              display: true,
              text: '时间'
            },
            ticks: {
              maxRotation: 45,
              minRotation: 0
            }
          },
          y: {
            beginAtZero: true,
            title: {
              display: true,
              text: '耗时 (ms)'
            },
            ticks: {
              callback: function(value) {
                return Math.round(value) + ' ms';
              }
            }
          }
        }
      }
    });

    console.log('图表绘制成功');
  } catch (error) {
    console.error('绘制图表时出错:', error);
  }
}

// 计算移动平均
function calculateMovingAverage(data, windowSize) {
  const result = [];
  for (let i = 0; i < data.length; i++) {
    const start = Math.max(0, i - Math.floor(windowSize / 2));
    const end = Math.min(data.length, i + Math.ceil(windowSize / 2));
    const window = data.slice(start, end);
    const avg = window.reduce((sum, val) => sum + val, 0) / window.length;
    result.push(Math.round(avg));
  }
  return result;
}

// 导出数据
function exportData() {
  const dataStr = JSON.stringify(performanceData, null, 2);
  const blob = new Blob([dataStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `network-stats-${Date.now()}.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// 重置为默认设置
async function resetSettings() {
  if (confirm('确定要重置设置为默认值吗？\n\n保留时间：1年\n最大记录数：1亿')) {
    const defaultSettings = { retentionDays: 365, maxRecords: 100000000 };
    await chrome.storage.local.set({ settings: defaultSettings });
    settings = defaultSettings;

    // 更新界面
    document.getElementById('retentionDays').value = 365;
    document.getElementById('maxRecords').value = 100000000;

    alert('设置已重置为默认值！');
  }
}

// 显示所有 URL（调试用）
function showAllUrls() {
  const uniqueUrls = [...new Set(performanceData.map(item => item.url))].sort();

  let message = `共捕获 ${uniqueUrls.length} 个唯一 URL：\n\n`;

  // 按路径名分组显示
  const urlsByPath = {};
  uniqueUrls.forEach(url => {
    try {
      const urlObj = new URL(url);
      const pathname = urlObj.pathname;
      const parts = pathname.split('/').filter(p => p);
      const lastPart = parts[parts.length - 1] || '/';

      if (!urlsByPath[lastPart]) {
        urlsByPath[lastPart] = [];
      }
      urlsByPath[lastPart].push(url);
    } catch (e) {
      if (!urlsByPath['[无效URL]']) {
        urlsByPath['[无效URL]'] = [];
      }
      urlsByPath['[无效URL]'].push(url);
    }
  });

  // 按路径名排序并显示
  Object.keys(urlsByPath).sort().forEach(pathName => {
    message += `\n【${pathName}】\n`;
    urlsByPath[pathName].forEach(url => {
      const count = performanceData.filter(item => item.url === url).length;
      message += `  ${url} (${count}次)\n`;
    });
  });

  // 创建可复制的模态窗口
  const modal = document.getElementById('detailModal');
  const detailContent = document.getElementById('detailContent');
  detailContent.textContent = message;
  modal.classList.add('show');
  modal.dataset.details = message;

  console.log('所有 URL:', uniqueUrls);
}

// 工具函数
function truncateUrl(url, maxLength = 60) {
  if (url.length <= maxLength) return url;
  return url.substring(0, maxLength) + '...';
}

function formatDate(date) {
  return date.toLocaleDateString('zh-CN');
}

function formatDateTime(date) {
  return date.toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function getMedian(numbers) {
  if (numbers.length === 0) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return Math.round((sorted[mid - 1] + sorted[mid]) / 2);
  }
  return sorted[mid];
}

// 计算百分位数
function getPercentile(numbers, percentile) {
  if (numbers.length === 0) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const index = Math.ceil((percentile / 100) * sorted.length) - 1;
  return Math.round(sorted[Math.max(0, index)]);
}

// 去除异常值（超过中位数*3的值）
function removeOutliers(numbers) {
  if (numbers.length === 0) return [];
  const median = getMedian(numbers);
  const threshold = median * 3;
  return numbers.filter(n => n <= threshold);
}

// 计算 P50（去除异常值后的中位数）
function getP50(numbers) {
  const filtered = removeOutliers(numbers);
  return getMedian(filtered);
}

function getDurationClass(duration) {
  if (duration < 100) return 'fast';
  if (duration < 500) return 'normal';
  return 'slow';
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}
