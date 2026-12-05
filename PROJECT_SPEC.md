# 差分音块台产品规格

声音制作者将单声道 PCM 编码为带独立预测器种子的差分音块，从指定样帧解码与原始试听比较，检查码率和误差后输出压缩二进制和 PCM。

主要用户为比较有损音频压缩效果的制作者。领域对象包括输入 PCM、音块、种子、量化步长、差分码、块索引、解码片段、误差。

## 输入、输出和规则

导入单声道 PCM WAV 或 `.dab` 文件。修改块长可重新编码有参考的素材，选起始帧和不含的结束帧可试听区间。导出压缩容器或当前窗口的 PCM WAV。

每块携带独立预测种子、步长索引和校验。码流使用自适应四位差分，尾块保留实际样本数。读取窗口仅解码相交块；已编码文件无参考时仍可试听，误差指标需要同区间原始样本。

### DABX 字节范围交付格式

DABX（魔数 `DABX`，扩展名 `.dabx`）是与 DAB1 并存的新交付格式，原 `.dab` 文件继续走 `openBlocks` 整读、逐块严格校验的原路径；UI 按头部魔数路由。

- 布局：32 字节头（魔数、版本、采样率、帧数、块长、索引条目长度、索引偏移/长度、索引校验、头校验）→ 定长索引（每条 16 字节：`start/count/offset/bytes`，整段带同一校验算法）→ 音块数据。索引几何必须帧范围连续、偏移首尾相接且总长等于范围源大小。
- DABX 音块在 DAB1 的种子 int16、步长 uint16、四位差分负载、尾部 uint16 校验之间，于校验覆盖区内加入 `blockStart u32` 与 `blockCount u16`（及保留标志），使每个块自证时间位置。
- 打开只发两次字节范围读取（头 32 字节、索引段）。试听或导出窗口只对 `floor(begin/blockFrames)..floor((end-1)/blockFrames)` 的索引记录读取 `record.bytes`。
- 每个读到的音块先核对实际长度等于索引编码长度，再核对块尾校验和，再核对内嵌帧范围与索引记录完全一致，最后核对步长/填充；全部通过后才解码样值。任何失败抛出带 `blockIndex/start/count/offset/reason` 的错误，不产出样值。
- 会话分别记录“本次/累积已核对块”和“整条检查报告”：只有逐块检查全部通过才显示“整条录音已校验”，否则显示“当前区间已校验（x/N 块）”。选区失败只更新错误状态，保留 `lastAudition` 与画面/播放器；整条检查可单独触发并列出全部坏块区间。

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
| 字节范围交付 | 打开 DABX 后点十几帧片段 | 只读头与索引，再只读覆盖音块；样值等于全量解码切片 | 索引/头校验失败拒绝打开 | `npm run demo -- rangeOpen`、`rangeSeek` |
| 错位音块拒绝 | 目录位置放入校验通过但属另一时间位置的块 | 帧范围绑定不一致即拒绝并指出两端帧范围 | 不得交出错误样值 | `npm run demo -- rangeSwap` |
| 远坏块与状态区分 | 远处块损坏时试听近处片段，再移到坏块 | 近处完成；坏区间精确定位且保留上次试听；可另做整条检查 | 不用静音冒充、不抹掉已证实试听 | `npm run demo -- rangeFarBad`、`rangeCheckHealthy` |
| 范围源兼容 | 以 Node 全局 File 作为字节范围源打开 | 头、索引、一个音块各一次范围读取 | 越界/截断被拒绝 | `npm run demo -- rangeFileSource`、`rangeIndexCorrupt` |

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
| 字节范围打开 DABX | `domain/range-format.js`、`domain/range-open.js`、`domain/range-source.js`、`ui/read-audio-file.js` |
| 按区间读块与三道核对 | `domain/range-audition.js`、`domain/range-block.js`、`domain/range-decode.js`、`domain/range-container.js` |
| 校验状态与整条检查 | `domain/range-session.js`、`domain/range-verify.js`、`ui/app.js`、`ui/codec-summary.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。专用测试套件留待后续开发。
