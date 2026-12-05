# 差分音块台

声音制作者将单声道 PCM 编码为带独立预测器种子的差分音块，从指定样帧解码与原始试听比较，检查码率和误差后输出压缩二进制和 PCM。

## 启动

需要 Node.js 20 或更高版本及 npm。支持 Linux。使用原生 JavaScript、HTML 和 CSS，无 npm 第三方依赖。

```sh
npm run build
npm start
```

浏览器打开 `http://127.0.0.1:8080`。需要不同端口时可运行 `PORT=8081 npm start`。

## 使用

导入单声道 PCM WAV 或 `.dab` 文件。修改块长可重新编码有参考的素材，选起始帧和不含的结束帧可试听区间。导出压缩容器或当前窗口的 PCM WAV。

## 验证

`npm run demo` 运行内置素材的十三项业务演示并打印结果。`npm run demo -- wav` 只执行一项。专用测试套件留待后续开发。更多业务规则见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
