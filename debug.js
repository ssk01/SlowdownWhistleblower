let debugChart = null;

async function checkExtensionStatus() {
  const output = document.getElementById('extensionStatus');
  let html = '<div style="margin-top: 15px;">';

  try {
    // 检查权限
    html += '<div class="status-item"><strong>扩展权限:</strong> ';
    if (chrome && chrome.storage) {
      html += '<span class="success">✓ storage 权限可用</span>';
    } else {
      html += '<span class="error">✗ storage 权限不可用</span>';
    }
    html += '</div>';

    // 检查 Service Worker
    html += '<div class="status-item"><strong>Service Worker:</strong> ';
    try {
      await chrome.runtime.sendMessage({type: 'ping'});
      html += '<span class="success">✓ 运行中</span>';
    } catch (e) {
      html += '<span class="error">✗ 未运行或无响应</span>';
    }
    html += '</div>';

    html += '</div>';
    output.innerHTML = html;
  } catch (error) {
    output.innerHTML = `<div class="error">检查失败: ${error.message}</div>`;
  }
}

async function viewStorageUsage() {
  const output = document.getElementById('storageData');
  try {
    const result = await chrome.storage.local.get(['performanceData', 'settings']);
    const data = result.performanceData || [];
    const settings = result.settings || { retentionDays: 365, maxRecords: 100000000 };

    // 计算存储大小
    const jsonString = JSON.stringify(result);
    const bytesUsed = new Blob([jsonString]).size;
    const mbUsed = (bytesUsed / 1024 / 1024).toFixed(2);
    const kbUsed = (bytesUsed / 1024).toFixed(2);

    // 计算平均每条记录大小
    const avgBytesPerRecord = data.length > 0 ? (bytesUsed / data.length).toFixed(0) : 0;

    // 读取配置的最大记录数
    const maxRecordsConfig = settings.maxRecords || 100000;

    // 估算理论最大可存储记录数（假设每条记录大小相同）
    const theoreticalMaxRecords = data.length > 0 ? Math.floor((10 * 1024 * 1024 * 1024) / avgBytesPerRecord) : 0;

    let html = '<div style="margin-top: 15px;">';
    html += '<div class="status-item">';
    html += `<strong>当前使用:</strong> <span class="info">${bytesUsed.toLocaleString()} 字节 (${kbUsed} KB / ${mbUsed} MB)</span>`;
    html += '</div>';

    html += '<div class="status-item">';
    html += `<strong>记录条数:</strong> ${data.length.toLocaleString()} / ${maxRecordsConfig.toLocaleString()} (${((data.length / maxRecordsConfig) * 100).toFixed(1)}%)`;
    html += '</div>';

    if (data.length > 0) {
      html += '<div class="status-item">';
      html += `<strong>平均每条记录:</strong> ${avgBytesPerRecord} 字节`;
      html += '</div>';

      html += '<div class="status-item">';
      html += `<strong>配置最大记录数:</strong> ${maxRecordsConfig.toLocaleString()} 条`;
      html += '</div>';

      html += '<div class="status-item">';
      html += `<strong>存储配额:</strong> Chrome 88+ 约 10 GB (无实际限制)`;
      html += '</div>';

      html += '<div class="status-item">';
      html += `<strong>理论最大记录数:</strong> ${theoreticalMaxRecords.toLocaleString()} 条 (按当前平均大小和存储配额计算)`;
      html += '</div>';

      // 统计不同类型请求
      const normalCount = data.filter(item => !item.isStream && item.type !== 'stream').length;
      const streamCount = data.filter(item => item.isStream || item.type === 'stream').length;

      html += '<div class="status-item">';
      html += `<strong>普通请求:</strong> ${normalCount.toLocaleString()} 条 | `;
      html += `<strong>流式请求:</strong> <span class="${streamCount > 0 ? 'success' : 'error'}">${streamCount.toLocaleString()} 条</span>`;
      html += '</div>';

      // 时间范围
      if (data.length > 0) {
        const timestamps = data.map(d => d.timestamp);
        const oldestTime = Math.min(...timestamps);
        const newestTime = Math.max(...timestamps);
        const timeRangeDays = ((newestTime - oldestTime) / (1000 * 60 * 60 * 24)).toFixed(1);

        html += '<div class="status-item">';
        html += `<strong>时间范围:</strong> ${timeRangeDays} 天`;
        html += `<br><small>最早: ${new Date(oldestTime).toLocaleString()}</small>`;
        html += `<br><small>最新: ${new Date(newestTime).toLocaleString()}</small>`;
        html += '</div>';
      }
    } else {
      html += '<p class="error">暂无数据</p>';
    }

    html += '</div>';
    output.innerHTML = html;
  } catch (error) {
    output.innerHTML = `<div class="error">读取失败: ${error.message}</div>`;
  }
}

async function viewStorageData() {
  const output = document.getElementById('storageData');
  try {
    const result = await chrome.storage.local.get(['performanceData', 'settings']);
    const data = result.performanceData || [];
    const settings = result.settings || {};

    let html = '<div style="margin-top: 15px;">';
    html += `<p><strong>数据条数:</strong> ${data.length}</p>`;
    html += `<p><strong>设置:</strong> ${JSON.stringify(settings)}</p>`;

    if (data.length > 0) {
      // 统计流式请求
      const streamCount = data.filter(item => item.isStream || item.type === 'stream').length;
      html += `<p><strong>流式请求数:</strong> <span class="${streamCount > 0 ? 'success' : 'error'}">${streamCount}</span></p>`;

      // 显示最近50条记录
      const recentCount = Math.min(50, data.length);
      html += `<p><strong>最近 ${recentCount} 条记录:</strong></p>`;
      html += '<pre style="max-height: 400px; overflow-y: auto;">' + JSON.stringify(data.slice(-50), null, 2) + '</pre>';
    } else {
      html += '<p class="error">暂无数据</p>';
    }

    html += '</div>';
    output.innerHTML = html;
  } catch (error) {
    output.innerHTML = `<div class="error">读取失败: ${error.message}</div>`;
  }
}

async function clearAllData() {
  if (!confirm('确定要清空所有数据吗？')) return;

  try {
    await chrome.storage.local.set({ performanceData: [] });
    alert('数据已清空！');
    viewStorageData();
  } catch (error) {
    alert('清空失败: ' + error.message);
  }
}

function testChartLibrary() {
  const output = document.getElementById('chartStatus');
  let html = '<div style="margin-top: 15px;">';

  if (typeof Chart !== 'undefined') {
    html += `<p class="success">✓ Chart.js 已加载 (版本 ${Chart.version})</p>`;
  } else {
    html += '<p class="error">✗ Chart.js 未加载</p>';
  }

  if (typeof Chart !== 'undefined' && Chart.registry) {
    html += '<p class="success">✓ Chart 注册表可用</p>';
  }

  html += '</div>';
  output.innerHTML = html;
}

function generateTestChart() {
  const output = document.getElementById('chartStatus');

  try {
    // 生成测试数据
    const now = Date.now();
    const data = [];
    for (let i = 0; i < 10; i++) {
      data.push({
        x: now - (10 - i) * 60000,  // 每分钟一个点
        y: 100 + Math.random() * 400
      });
    }

    // 销毁旧图表
    if (debugChart) {
      debugChart.destroy();
    }

    const ctx = document.getElementById('debugChart');
    debugChart = new Chart(ctx, {
      type: 'line',
      data: {
        datasets: [{
          label: '测试数据',
          data: data,
          borderColor: 'rgba(52, 152, 219, 0.8)',
          backgroundColor: 'rgba(52, 152, 219, 0.1)',
          borderWidth: 2
        }]
      },
      options: {
        responsive: false,
        scales: {
          x: {
            type: 'time',
            title: { display: true, text: '时间' }
          },
          y: {
            beginAtZero: true,
            title: { display: true, text: '耗时 (ms)' }
          }
        }
      }
    });

    output.innerHTML = '<p class="success">✓ 图表生成成功！</p>';
  } catch (error) {
    output.innerHTML = `<p class="error">✗ 生成失败: ${error.message}</p>`;
    console.error(error);
  }
}

function testStreamMonitoring() {
  const output = document.getElementById('streamStatus');
  output.innerHTML = '<p class="info">请打开浏览器控制台查看日志，然后访问支持 SSE 的网站并触发请求。</p>';
  output.innerHTML += '<p>控制台中应该能看到以 <code>[Chrome Stats]</code> 开头的日志。</p>';
}

// 页面加载时自动检查
window.addEventListener('load', () => {
  // 绑定按钮事件
  document.getElementById('btnCheckStatus').addEventListener('click', checkExtensionStatus);
  document.getElementById('btnViewStorageUsage').addEventListener('click', viewStorageUsage);
  document.getElementById('btnViewStorageData').addEventListener('click', viewStorageData);
  document.getElementById('btnClearAllData').addEventListener('click', clearAllData);
  document.getElementById('btnTestChart').addEventListener('click', testChartLibrary);
  document.getElementById('btnGenerateChart').addEventListener('click', generateTestChart);
  document.getElementById('btnTestStream').addEventListener('click', testStreamMonitoring);

  // 自动执行检查
  checkExtensionStatus();
  testChartLibrary();
});
