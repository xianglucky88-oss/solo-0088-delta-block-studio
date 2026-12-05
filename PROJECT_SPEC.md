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
| 接头咔声归因 | 有单声道 PCM 时对当前压缩结果做块界诊断 | 三轨（实际压缩/原声/同源连续对照）按同一绝对帧位置试听，报告异常所在相邻样帧对与判定 | 单帧选区或半对证据不足；原声同处突变只核对不标记；无原声仅试听不归因 | `npm run demo -- click` |

## 接头咔声诊断规则

用户在压缩成品中听到咔声时，诊断只回答“是否由差分预测在音块接头重新起步造成”。核心证据全部绑定从零计数的绝对样帧对 `(i, i+1)`，并在 16 位 PCM 整数样值尺度上比较：

- **实际压缩**：当前 `.dab`/会话压缩结果的整段精确重构（含每块独立种子重启）。
- **原声**：导入的单声道 16 位 PCM（归一化浮点仅供播放，证据按 `toPcm` 回到整数尺度）。
- **同源对照**：同一原声、同一套种子/步长估计与四位自适应差分，仅用一个连续预测器跑完整段、不在块界重新起步；纯内存生成，不改动压缩成品。

操作者设置最小可报告变化量 `T`（默认 500）。对每个压缩块界对（右帧为某块起点）：压缩跳变 `≥ T` 且原声同对跳变 `< T` 时标记为“归因 · 块界预测器重启”，并以对照跳变是否明显减弱作为旁证；原声同对跳变 `≥ T` 时判为“排除 · 原声自身突变”，可核对但不标记；压缩跳变 `< T` 为未达报告量。非块界的大跳变只计数，不进入接头归因表。

选区 `[begin,end)`（end 不含）只保留两个端点都在选区内的相邻对；只框进一个样帧时结论为证据不足。诊断在整段真实数据上一次性计算，拖动或更换选区只过滤展示，共同保留的帧对证据与判定完全相同；试听与逐对上下文都直接切片三轨真实样值，不补填充、不从选区起点重新编码。尾部按原声实际长度（与压缩帧数一致）试听。只打开 `.dab` 没有原声时，压缩试听与既有区间功能照常，界面明确说明无法做此项归因；可为已打开的 DAB 配对同时间轴单声道 WAV 后再诊断。

规定核对素材为 193 帧（第 63..191 帧样值 4096，其余为 0）、块长 64、`T=500`：必须找到第 63→64 帧的块界重启异常（压缩跳变 4040、原声 0、连续对照 112），第 191→192 帧的原声突降（4096）只核对不标记；换覆盖两处的选区结论不变，`[63,64)` 单帧选区报告证据不足。界面“载入 193 帧核对素材（块长 64）”按钮与 `npm run demo -- click` 使用同一素材模块。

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
| 接头咔声归因 | `domain/junction-diagnosis.js`、`domain/click-fixture.js`、`ui/click-diagnosis.js`、`ui/click-strip.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。`npm run demo -- click` 用 193 帧规定素材核对块界归因、原声突变排除、选区不变性、单帧证据不足、半对排除、尾部长度、成品不变与无原声模式。专用测试套件留待后续开发。
