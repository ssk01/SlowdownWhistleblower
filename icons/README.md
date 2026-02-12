# 图标文件

这个文件夹应该包含三个尺寸的 PNG 图标：

- `icon16.png` - 16x16 像素
- `icon48.png` - 48x48 像素
- `icon128.png` - 128x128 像素

## 临时解决方案

如果暂时没有图标，可以：

1. **删除 manifest.json 中的图标配置**：
   ```json
   // 删除或注释掉这部分
   "icons": {
     "16": "icons/icon16.png",
     "48": "icons/icon48.png",
     "128": "icons/icon128.png"
   }
   ```

2. **使用在线工具生成简单图标**：
   - https://www.favicon-generator.org/
   - https://realfavicongenerator.net/

3. **自己设计**：
   - 使用 Figma、Sketch、或任何图像编辑软件
   - 建议使用简单的图标主题，如：统计图表、速度表、时钟等

## 图标设计建议

- 使用简洁的设计，在小尺寸下也清晰可见
- 考虑使用品牌色彩
- 确保在浅色和深色背景下都能看清
- PNG 格式，支持透明背景
