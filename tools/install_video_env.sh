#!/bin/bash
set -e

echo "==============================================="
echo "开始安装 AI 视频制作环境 (Node.js + Python + FFmpeg)"
echo "==============================================="

# 检查/安装 ffmpeg
if ! command -v ffmpeg &> /dev/null; then
    echo "正在安装 ffmpeg..."
    sudo apt update && sudo apt install -y ffmpeg
else
    echo "ffmpeg 已安装: $(ffmpeg -version | head -n1)"
fi

# 检查 Node.js
if ! command -v node &> /dev/null; then
    echo "未检测到 Node.js，推荐通过 nvm 或 fnm 安装最新 LTS 版本。"
    echo "执行: curl -fsSL https://fnm.vercel.app/install | bash"
else
    echo "Node.js 已安装: $(node -v)"
fi

# 检查 Python 及基础图形库
if ! command -v python3 &> /dev/null; then
    echo "正在安装 Python3 及 pip..."
    sudo apt install -y python3 python3-pip
else
    echo "Python3 已就绪: $(python3 --version)"
fi

echo "==============================================="
echo "安装 Playwright (用于网页逐帧截图)"
echo "==============================================="
# 如果本目录下没有 package.json，初始化一个
if [ ! -f "package.json" ]; then
    npm init -y > /dev/null
fi
npm install playwright
npx playwright install chromium

echo "==============================================="
echo "安装 Python 视频及图像处理库"
echo "==============================================="
pip3 install --upgrade pip
pip3 install pillow numpy manim moviepy

echo "==============================================="
echo "环境配置完成！"
echo "你可以开始运行 HyperFrames、Remotion 或 Manim 项目了。"
echo "==============================================="
