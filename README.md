# 差分音块台

声音制作者将单声道或双声道 PCM 编码为带独立预测器种子的差分音块，从指定样帧解码与原始试听比较，检查码率和误差后输出压缩二进制和 PCM。双声道素材可按段在左右表示（L/R）与中侧表示（M/S）之间选择，试听左右始终对应原始声道。

## 启动

需要 Node.js 20 或更高版本及 npm。支持 Linux。使用原生 JavaScript、HTML 和 CSS，无 npm 第三方依赖。

```sh
npm run build
npm start
```

浏览器打开 `http://127.0.0.1:8080`。需要不同端口时可运行 `PORT=8081 npm start`。

## 使用

导入单声道或双声道 PCM WAV 或 `.dab` 文件。修改块长可重新编码有参考的素材；“段表示”可选择自动按段选择、强制左右 L/R 或强制中侧 M/S。选起始帧和不含的结束帧可试听区间，双声道会分别绘制/播放左右轨。导出压缩容器（单声道 DAB1 / 双声道 DAB2）或当前窗口的 PCM WAV（单轨或双轨）。

### 双声道按段表示

- 容器为 DAB2：16 字节头（magic `DAB2`、采样率、帧数、块长、声道数 2），其后每个段对应一个块长网格区间，包含 1 字节表示标记（`0=lr`、`1=ms`）、1 字节保留和两个各自带种子/步长/校验的标准差分组件块。
- LR 段直接编码原始左右整数 PCM；MS 段使用范围安全的取整 Haar 变换 `M=(L+R)>>1`、`S=(L-R)>>1`。该变换对任意 Int16 输入（含 `L=32767,R=-32768` 的反相高峰，差值达 65535）都不会把组件压回单声道满幅而削顶；宽域 `M=L+R,S=L-R` 变换另见 `domain/mid-side.js`。
- 每个组件块独立播种、按帧确定性恢复，逆变换逐帧进行，因此任意窗口、只取右声道、或从表示切换后的任意样帧开始解码，都与整段解码的同一声道切片逐值一致。
- 自动选择会对每段分别试编码 LR/MS 并比较回到左右声道后的重构平方误差，同失真时优先 MS（相关/反相段侧或中分量安静）。也可通过 `encodeStereo(source, blockFrames, { mode })`、`{ plan: ['ms','lr',...] }` 或 `{ plan(record, ctx) }` 显式指定。
- 容器打开时校验全部段：未知表示标记、长度不符/缺失配对块、配对块校验失败都会抛出错误并拒绝该容器；区间解码同样通过独立块路径校验。
- 原有 DAB1 单声道容器的字节布局与读取路径保持不变，仍按原声道读取；`monoSource` 依旧拒绝双声道 WAV，双声道请用 `stereoSource` / `audioSource`。

## 验证

`npm run demo` 运行内置素材的十三项业务演示并打印结果；`npm run demo -- wav` 只执行一项（原有十项 `wav/encode/index/seek/seed/partial/corrupt/quality/external/export`，新增 `stereo/stereo-ms/stereo-corrupt`）。`npm test` 运行 `tests/` 下的 node:test 套件，覆盖变换范围、按段选择、跨切换区间与单声道一致性、容器拒绝和 DAB1 兼容。更多业务规则见 [PROJECT_SPEC.md](PROJECT_SPEC.md)。
