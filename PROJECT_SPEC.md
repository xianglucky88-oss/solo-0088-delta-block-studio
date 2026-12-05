# 差分音块台产品规格

声音制作者将单声道 PCM 编码为带独立预测器种子的差分音块，从指定样帧解码与原始试听比较，检查码率和误差后输出压缩二进制和 PCM。

主要用户为比较有损音频压缩效果的制作者。领域对象包括输入 PCM、音块、种子、量化步长、差分码、块索引、解码片段、误差。

## 输入、输出和规则

导入单声道 PCM WAV 或 `.dab` 文件。修改块长可重新编码有参考的素材，选起始帧和不含的结束帧可试听区间。导出压缩容器或当前窗口的 PCM WAV。

每块携带独立预测种子、步长索引和校验。码流使用自适应四位差分，尾块保留实际样本数。读取窗口仅解码相交块；已编码文件无参考时仍可试听，误差指标需要同区间原始样本。

## 业务流程

| 流程 | 操作 | 可观察结果 | 边界 | 本地演示 |
| --- | --- | --- | --- | --- |
| 导入单声道 | 选择单声道 PCM WAV | 保留采样率和样本序列 | 拒绝双声道来源 | `npm run demo -- wav` |
| 自适应差分编码 | 选择 256 帧块长并重编码 | 等同输入获得相同码流 | 采样规模与块参数受容器约束 | `npm run demo -- encode` |
| 独立音块索引 | 选择含尾部短块的合成样例 | 头部与帧计数能定位独立块 | 最后一个块记录实际长度 | `npm run demo -- index` |
| 跨块范围试听 | 读 251 至 273 帧窗口 | 只读两个块且样值等于全量解码的切片 | 空窗口或非法范围被拒绝 | `npm run demo -- seek` |
| 首帧独立恢复 | 从中间块起始帧开始读 | 首帧依靠块内种子恢复 | 无需上一块的预测器状态 | `npm run demo -- seed` |
| 尾块片段 | 选取输出末尾两帧 | 仅访问一个短尾块 | 末尾之后不计入输出 | `npm run demo -- partial` |
| 内容校验和截断 | 导入损坏的编码容器 | 定位到坏块或长度错误 | 损坏输入不会替代原会话 | `npm run demo -- corrupt` |
| 重构误差 | 选择同一区间比较原声和解码 | 计算 RMS 与峰值误差 | 指标只比较同帧窗 | `npm run demo -- quality` |
| 外部容器无参考 | 打开已经编码的容器 | 可直接读取和试听任意合法窗口 | 无参考时不显示误差 | `npm run demo -- external` |
| 导出片段 | 选择窗口后下载解码 WAV | WAV 只含被选中的样本范围 | 空范围不生成导出 | `npm run demo -- export` |
| 预算精度优化 | 给定总字节上限与各瞬态区最大样值误差，逐块选择编码精度 | 输出满足双限制且全曲解码 SSE 最小的 DAB2 组合，末块不满时余量升级给 SSE 收益最大的块 | 瞬态要求不可达或可行组合超预算时分类报错并保留上一份交付件 | `npm run demo -- budget` |

## 字节预算与瞬态精度优化

容器在 DAB1（固定四位差分，魔数 `DAB1`，16 字节头，块布局 `6 + ceil((帧数-1)/2)`）之外增加 DAB2（魔数 `DAB2`）：16 字节基头中 `uint16@14` 为精度表长度，基头后每块一个字节记录该块差分码宽度（默认阶梯 4/6/8 位）。块本身仍为 `int16 种子值 + uint16 种子步长 + 位打包差分码 + uint16 校验`，块开销固定 6 字节，末块按实际帧数计长。DAB1 文件与旧固定精度音块的解码路径保持不变。

优化输入为单声道音源、块长、成品总字节上限 `budget` 和瞬态标记 `[{start,end,maxError,unit?}]`（半开帧区间，误差默认归一化浮点，与 `quality.errorMetrics` 同域；`unit:'pcm'` 按 int16 量化级比较）。规则：

1. 每个音块、每个精度级别都经真实编码与解码链路测量：块平方误差（含块首种子帧）与各瞬态区在该块内样值段的峰值误差。
2. 瞬态约束按帧归属到相交块；标记横跨块界时，每一侧相交块都必须各自达标。任一标记段在所有精度下都不达标，返回 `transient-unreachable`。
3. 满足瞬态约束的每块最低成本组合仍超预算时，返回 `budget-exceeded` 并给出最小所需字节与缺口。
4. 否则以总字节为容量做精确多重选择背包动态规划，允许相邻块选择不同精度，最小化整条录音实际解码样值平方误差之和；并列时取更低字节/更低精度。DP 结果与小体量全组合穷举一致（`test/optimizer.test.js`）。
5. 成功后 `encodePlan` 组装 DAB2 并经 `openBlocks + decode` 独立复核字节数、逐帧瞬态约束与任意窗口和全量解码切片的一致性；`optimizeDelivery`/`createDeliveryKeeper` 只在复核成功时替换交付件，失败原样保留上一份有效 DAB1/DAB2 缓冲区。

末块不满的边际核对（`tools/budget-scenarios.js` 的 `marginal`）：7 块（6×128 + 40）、双精度阶梯下基线 469 字节，预算 532（恰够一次四位→八位升级）；第 2 块强瞬态的 SSE 收益 0.161 远大于短末块升级的 0.003，求解器把唯一升级给第 2 块，而不是更便宜（+19 字节）的末块。

## 源码职责

`index.html` 加载 `ui/app.js`。`ui/` 处理表单、文件交互和页面呈现。`domain/` 处理领域模型及计算，以值、样本数组或显式状态传递结果。文件接口使用浏览器的本地读取和下载能力。构建工具检查生产模块并复制页面源码到 `dist/`，Node.js 服务从该目录提供资源。

| 流程 | 主要参与模块 |
| --- | --- |
| 导入单声道 | `domain/riff.js`、`domain/wave-read.js`、`domain/wave-format.js`、`domain/mono-source.js` |
| 自适应差分编码 | `domain/encode.js`、`domain/encode-block.js`、`domain/quantizer.js`、`domain/block-layout.js` |
| 独立音块索引 | `domain/file-header.js`、`domain/open-blocks.js`、`domain/read-block.js`、`domain/block-layout.js` |
| 跨块范围试听 | `domain/seek.js`、`domain/decode.js`、`domain/decode-block.js`、`ui/frame-range.js` |
| 首帧独立恢复 | `domain/initial-seed.js`、`domain/read-block.js`、`domain/predictor.js`、`domain/decode-block.js` |
| 尾块片段 | `domain/open-blocks.js`、`domain/seek.js`、`domain/decode.js`、`domain/block-layout.js` |
| 内容校验和截断 | `domain/block-checksum.js`、`domain/read-block.js`、`domain/open-blocks.js`、`domain/session.js` |
| 重构误差 | `domain/seek.js`、`domain/decode.js`、`domain/quality.js`、`domain/session.js` |
| 外部容器无参考 | `domain/file-header.js`、`domain/open-blocks.js`、`domain/decode.js`、`domain/session.js` |
| 导出片段 | `ui/frame-range.js`、`domain/seek.js`、`domain/decode.js`、`domain/wave-write.js` |
| 预算精度优化 | `domain/precision.js`、`domain/block-codec.js`、`domain/nibble.js`、`domain/optimizer.js`、`domain/markers.js`、`domain/plan-encode.js`、`domain/delivery.js`、`domain/file-header.js`、`domain/block-layout.js`、`domain/open-blocks.js`、`ui/budget-panel.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。`npm run demo` 运行原有十项业务演示并追加 `budget` 预算优化五项核对；`npm run budget` 单独运行该核对并打印 JSON 报告。`npm test` 运行 `test/` 下的 node:test 套件，覆盖 DP 对全组合穷举、字节核算、跨块界瞬态、任意试听窗口一致性、DAB1 兼容与损坏/填充校验、扩展 API 以及浏览器入口的 DOM 冒烟。专用测试套件随功能持续补充。
