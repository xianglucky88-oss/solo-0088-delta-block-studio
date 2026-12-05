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
| 制作恢复附件 | 同时给旧 DAB 与原始 WAV，填保护区间和字节上限 | 重编码与旧 DAB 逐字节相同才生成 DAP1 附件；附件不超上限 | 不配套提示换回素材；超限告知实际大小并保留上次附件 | `npm run attach-check` |
| 多附件还原 | 收件人只开 DAB 并装入多件 DAP1 | 保护区还原原始 16 位样值，区外仍是 DAB 解码值；选区与整条截片逐样一致 | 指纹错配、损坏、范围无效、重叠首帧冲突均整件拒绝且不动当前版本 | `npm run attach-check` |
| 取下附件 | 从已装列表取下单件 | 其余附件覆盖的样值继续保留，取下范围回到 DAB 解码值 | 未知附件不可取下 | `npm run attach-check` |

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
| 附件制件与逐字节配套闸门 | `domain/attachment-make.js`、`domain/attachment-desk.js`、`domain/attach-format.js`、`domain/attach-codec.js`、`domain/hash.js`、`domain/varint.js` |
| 多附件装入、冲突与还原 | `domain/restoration.js`、`domain/attach-format.js`、`domain/decode.js`、`ui/attach-panel.js`、`ui/app.js` |

## 恢复附件（DAP1）规则

- 附件是独立于 DAB 交付的小容器（魔数 `DAP1`，扩展名 `.dap`），携带若干 `[begin,end)` 帧区间的原始 16 位样值；帧号从 0 开始，含起点、不含终点，区间可重叠、可跨音块边界。
- 制件必须同时读取旧 DAB 与原始单声道 WAV：用旧 DAB 的 `blockFrames` 经现有 `encode` 重编码 WAV，结果与旧 DAB 逐字节相同才允许制件；否则提示换回配套素材。
- 容器头部记录采样率、帧数、块长、DAB 字节数与整份 DAB 的 FNV-1a64 指纹；装入时逐项比对，任一不符即拒绝，同规格的另一份录音不能套用。
- 附件全部实际字节（含头、目录、载荷、校验和）计入操作者给定上限；超限抛出带实际大小的错误且不替换“上次已备好的附件”。
- 载荷按区间选择无损 int16 原始或游程编码；容器带 FNV-1a32 校验和，解析严格检查魔数、版本、目录排列、计数与载荷长度。
- 装入在副本上事务性合并：与已装附件（及同件内重叠区间）逐样核对，按帧号升序报告第一个不同的冲突帧并拒绝整件；损坏、校验失败或范围无效同样不改变当前可听版本。
- 还原时覆盖帧取附件 Int16 样值，其余帧取 `decode` 的 DAB 值；`restoreRange` 与 `restoreAll` 同一路径，选区试听/WAV 导出与整条还原截片逐样一致。取下附件后由剩余附件重建覆盖层。

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。`npm run attach-check` 以题目指定的 8 kHz、4101 帧、块长 1024 分段常量素材核对附件全流程并落盘产物；`npm run demo -- attach` 复用同一场景。专用测试套件留待后续开发。
