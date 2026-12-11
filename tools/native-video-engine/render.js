import { chromium } from 'playwright';
import { execSync } from 'child_process';
import { createRequire } from 'module';
import * as fs from 'fs';
import * as path from 'path';

// ESM 下没有 require，需要显式构造才能加载 CJS 包（如 @ffmpeg-installer/ffmpeg）
const require = createRequire(import.meta.url);
const REUSE_FRAMES = process.env.REUSE_FRAMES === '1';

// 解析 ffmpeg 可执行文件：优先用 npm 自带的静态二进制，找不到再退到系统 PATH
function resolveFfmpeg() {
    try {
        const { path: bundled } = require('@ffmpeg-installer/ffmpeg');
        if (fs.existsSync(bundled)) {
            // 某些环境下解包会丢失可执行位，补一手
            try { fs.chmodSync(bundled, 0o755); } catch (_) {}
            return bundled;
        }
    } catch (_) { /* 未安装则忽略 */ }

    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
        const candidate = path.join(dir, 'ffmpeg');
        try {
            fs.accessSync(candidate, fs.constants.X_OK);
            return candidate;
        } catch (_) { /* 继续找 */ }
    }
    throw new Error('找不到可执行的 ffmpeg：请运行 npm install 或安装系统 ffmpeg');
}

// 引擎配置
const FPS = 30; // 帧率
const DURATION = 12; // 默认渲染 12 秒
const WIDTH = 1080;
const HEIGHT = 1920; // 竖屏
const TOTAL_FRAMES = FPS * DURATION;
const OUT_DIR = path.join(process.cwd(), 'frames');

async function renderVideo() {
    console.log(`🚀 开始原生视频渲染流程: ${WIDTH}x${HEIGHT} @ ${FPS}fps, 共 ${DURATION}s`);

    // 清理旧帧（REUSE_FRAMES=1 时沿用已截好的帧，只重新压制）
    if (!REUSE_FRAMES) {
        if (fs.existsSync(OUT_DIR)) {
            fs.rmSync(OUT_DIR, { recursive: true, force: true });
        }
        fs.mkdirSync(OUT_DIR, { recursive: true });
    }

    if (!REUSE_FRAMES) {
        const browser = await chromium.launch({ headless: true });
        const context = await browser.newContext({
            viewport: { width: WIDTH, height: HEIGHT },
            deviceScaleFactor: 2 // 两倍超分采样保证清晰度
        });
        const page = await context.newPage();

        // 注入核心的时间控制垫片 (Hack RequestAnimationFrame & Date.now)
        await page.addInitScript(`
            window.__FRAME_TIME__ = 0;
            const originalDateNow = Date.now;
            const originalPerformanceNow = performance.now.bind(performance);

            // 冻结时间，完全由外部脚本控制推演
            Date.now = () => window.__FRAME_TIME__;
            performance.now = () => window.__FRAME_TIME__;

            window.requestAnimationFrame = (cb) => {
                return setTimeout(() => cb(window.__FRAME_TIME__), 0);
            };
        `);

        // 指向要渲染的网页 (这里使用同一目录下的 index.html)
        const targetUrl = `file://${path.join(process.cwd(), 'index.html')}`;
        console.log(`📥 加载动画源码: ${targetUrl}`);
        await page.goto(targetUrl, { waitUntil: 'networkidle' });

        console.log(`📸 开始逐帧捕获 (共 ${TOTAL_FRAMES} 帧)...`);

        // 逐帧截图循环
        for (let frame = 1; frame <= TOTAL_FRAMES; frame++) {
            // 步进时间：一帧占用的毫秒数
            const currentTime = (frame / FPS) * 1000;

            // 将时间推送给网页内部
            await page.evaluate((time) => {
                window.__FRAME_TIME__ = time;
                // 触发页面内的 timelineUpdate 钩子（如果页面实现了的话）
                if(window.timelineUpdate) window.timelineUpdate(time);
            }, currentTime);

            // 等待页面重绘
            await page.waitForTimeout(5);

            // 截图保存为 0001.png 格式
            const frameNum = String(frame).padStart(4, '0');
            const framePath = path.join(OUT_DIR, `${frameNum}.png`);

            await page.screenshot({
                path: framePath,
                type: 'png',
                animations: 'disabled'
            });

            // 简易进度条
            if (frame % FPS === 0) {
                process.stdout.write(`✅ 进度: ${frame/FPS}s / ${DURATION}s\n`);
            }
        }

        await browser.close();
    } else {
        const count = fs.existsSync(OUT_DIR) ? fs.readdirSync(OUT_DIR).filter(f => f.endsWith('.png')).length : 0;
        if (count === 0) throw new Error(`REUSE_FRAMES=1 但 ${OUT_DIR} 中没有帧，请先正常渲染一次`);
        console.log(`♻️ 复用已有帧: ${count} 张，跳过截图阶段`);
    }

    console.log(`🎬 开始 FFmpeg 视频压制...`);

    const ffmpegPath = resolveFfmpeg();

    const outVideo = path.join(process.cwd(), 'output.mp4');
    // FFmpeg 压制命令：读帧 -> H.264 编码 -> 保证色彩不偏 -> 输出 MP4
    // 由于之前 page.screenshot 受 deviceScaleFactor=2 影响，尺寸为 2160x3840
    // 我们在此通过 -vf "scale=1080:1920" 缩小回标准的 1080p
    const ffmpegCmd = `"${ffmpegPath}" -y -framerate ${FPS} -i "${OUT_DIR}/%04d.png" -vf "scale=${WIDTH}:${HEIGHT}" -c:v libx264 -pix_fmt yuv420p -preset fast -crf 18 "${outVideo}"`;

    try {
        execSync(ffmpegCmd, { stdio: 'inherit' });
        console.log(`🎉 视频渲染成功！文件保存在: ${outVideo}`);
    } catch (e) {
        console.error('❌ FFmpeg 压制失败', e);
    }
}

renderVideo().catch(console.error);
