let testChart = null;

function checkLibraries() {
  const status = document.getElementById('status');
  let message = '<h3>库加载状态：</h3><ul>';

  if (typeof Chart !== 'undefined') {
    message += '<li style="color: green;">✓ Chart.js 已加载 (版本: ' + Chart.version + ')</li>';
  } else {
    message += '<li style="color: red;">✗ Chart.js 未加载</li>';
  }

  if (typeof Chart !== 'undefined' && Chart.registry) {
    message += '<li style="color: green;">✓ Chart.js 注册表可用</li>';
  }

  message += '</ul>';
  status.innerHTML = message;
}

function generateTestData() {
  const status = document.getElementById('status');
  status.innerHTML = '<p>正在生成测试数据并绘制图表...</p>';

  // 生成测试数据：过去24小时的随机请求耗时
  const now = Date.now();
  const data = [];
  for (let i = 0; i < 20; i++) {
    const timestamp = now - (24 * 60 * 60 * 1000) + (i * 60 * 60 * 1000); // 每小时一个点
    const duration = 100 + Math.random() * 400; // 100-500ms 随机耗时
    data.push({
      x: new Date(timestamp),
      y: Math.round(duration)
    });
  }

  console.log('测试数据:', data);

  // 销毁旧图表
  if (testChart) {
    testChart.destroy();
  }

  try {
    const ctx = document.getElementById('testChart');
    testChart = new Chart(ctx, {
      type: 'line',
      data: {
        datasets: [{
          label: '请求耗时',
          data: data,
          borderColor: 'rgba(52, 152, 219, 0.8)',
          backgroundColor: 'rgba(52, 152, 219, 0.1)',
          borderWidth: 2,
          pointRadius: 4,
          tension: 0.1
        }]
      },
      options: {
        responsive: true,
        plugins: {
          legend: {
            display: true,
            position: 'top'
          }
        },
        scales: {
          x: {
            type: 'time',
            time: {
              displayFormats: {
                hour: 'MM-dd HH:mm',
                day: 'MM-dd'
              }
            },
            title: {
              display: true,
              text: '时间'
            }
          },
          y: {
            beginAtZero: true,
            title: {
              display: true,
              text: '耗时 (ms)'
            }
          }
        }
      }
    });

    status.innerHTML = '<p style="color: green;">✓ 图表绘制成功！</p>';
    console.log('图表对象:', testChart);
  } catch (error) {
    status.innerHTML = '<p style="color: red;">✗ 绘制失败: ' + error.message + '</p>';
    console.error('绘制图表时出错:', error);
  }
}

// 页面加载时自动检查
window.addEventListener('load', () => {
  // 绑定按钮事件
  document.getElementById('btnGenerateTest').addEventListener('click', generateTestData);
  document.getElementById('btnCheckLibs').addEventListener('click', checkLibraries);

  // 自动检查库
  checkLibraries();
});
