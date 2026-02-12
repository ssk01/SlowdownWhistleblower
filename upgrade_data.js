// 数据升级脚本：将旧的流式请求数据标记为 stream 类型
// 使用方法：在统计页面的控制台中运行此脚本

async function upgradeStreamData() {
  console.log('开始升级数据...');

  const result = await chrome.storage.local.get(['performanceData']);
  const data = result.performanceData || [];

  console.log(`总数据量: ${data.length} 条`);

  let upgraded = 0;

  // 识别需要升级的 URL 模式（可以根据需要添加更多）
  const streamUrlPatterns = [
    '/api/chat',
    '/v1/chat/completions',
    '/api/completions',
    // 可以添加更多流式接口的 URL 特征
  ];

  // 升级数据
  const upgradedData = data.map(item => {
    // 跳过已经标记为流式的数据
    if (item.isStream || item.type === 'stream') {
      return item;
    }

    // 检查 URL 是否匹配流式请求模式
    const isStreamUrl = streamUrlPatterns.some(pattern => item.url.includes(pattern));

    if (isStreamUrl) {
      upgraded++;
      // 升级数据结构
      return {
        ...item,
        type: 'stream',
        isStream: true,
        streamMetrics: {
          ttft: item.duration || null,  // 旧数据的 duration 当作 TTFT
          firstContentTime: null,        // 旧数据没有这个信息
          totalDuration: null            // 旧数据没有这个信息
        }
      };
    }

    return item;
  });

  // 保存升级后的数据
  await chrome.storage.local.set({ performanceData: upgradedData });

  console.log(`✅ 数据升级完成！`);
  console.log(`- 总数据量: ${data.length} 条`);
  console.log(`- 已升级: ${upgraded} 条`);
  console.log(`- 未改动: ${data.length - upgraded} 条`);
  console.log(`\n请刷新统计页面查看效果。`);

  return {
    total: data.length,
    upgraded: upgraded,
    unchanged: data.length - upgraded
  };
}

// 运行升级（带确认）
if (confirm('确定要升级数据吗？\n\n这会将旧的 /api/chat 等流式请求标记为"流式"类型。\n不会丢失任何数据，但建议先导出数据备份。')) {
  upgradeStreamData().then(result => {
    alert(`升级完成！\n\n总数据: ${result.total} 条\n已升级: ${result.upgraded} 条\n未改动: ${result.unchanged} 条`);
    // 刷新页面
    location.reload();
  });
}
