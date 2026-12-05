# 差分音块台产品规格

声音制作者将单声道 PCM 编码为带独立预测器种子的差分音块，从指定样帧解码与原始试听比较，检查码率和误差后输出压缩二进制和 PCM。

主要用户为比较有损音频压缩效果的制作者。领域对象包括输入 PCM、音块、种子、量化步长、差分码、块索引、解码片段、误差。

## 输入、输出和规则

导入单声道 PCM WAV 或 `.dab` 文件。修改块长可重新编码有参考的素材，选起始帧和不含的结束帧可试听区间。导出压缩容器或当前窗口的 PCM WAV。

每块携带独立预测种子、步长索引和校验。码流使用自适应四位差分，尾块保留实际样本数。读取窗口仅解码相交块；已编码文件无参考时仍可试听，误差指标需要同区间原始样本。

多块剪接把数个同采样率 `.dab` 文件的有序半开区间 `[begin,end)` 接成从帧 0 连续计数的成品轴，切点允许落在块中间。区间内被完整覆盖的旧音块整块逐字节复制（种子、步长、四位差分负载与校验全部原样保留，解码波形随之逐样值不变）；只有区间边界切断的边块先从旧块独立解码所选帧，再以自带种子重新编码。剪接交付件在文件头偏移 14 的标志位置索引标志（`0x0001`），并于 16 字节头后写入显式块索引表（每块的成品起点、帧数、字节偏移与字节数），使任意连续块布局都能被 `openBlocks`/`seekBlocks`/`decode` 正确定位；标志为 0 的传统容器仍按头中的块长均匀分块。剪接提交具有事务性：规划、渲染与重开自检全部成功后才替换当前成品，误选不同采样率或遇到无效源区间时抛出明确错误，上一份剪接结果保持可用、可试听、可导出。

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
| 多块剪接 | 加入数个同采样率 `.dab` 音块并为每个文件选样帧区间（切点可在块中间） | 完整保留的旧音块逐字节复制编码负载且解码波形不变；成品帧轴从 0 连续，剪接点前后定位与从头播放同段一致；重开交付件同样成立 | 异采样率或非法源区间被拒绝时，当前已有剪接结果仍可用 | `npm run demo -- stitch` |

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
| 多块剪接成品 | `ui/stitch-panel.js`、`domain/stitch.js`、`domain/stitch-index.js`、`domain/seek.js`、`domain/open-blocks.js`、`domain/file-header.js`、`domain/decode-block.js`、`domain/encode-block.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。专用测试套件留待后续开发。
