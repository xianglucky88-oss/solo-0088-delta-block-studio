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
| 流式写块 | 未知总时长前分批送入 PCM | 完整块随录随确认写入暂存件，内存不随时长增长 | 半样帧或半截块不提前封成短块 | `npm run demo -- stream` |
| 断点续录 | 在半样帧与半音块处退出后重开暂存件 | 确认块保留，从确认的 PCM 字节接着送 | 未确认尾巴截除，暂存件不被播放器误认 | `npm run demo -- resume` |
| 完结交付 | 明确结束且末样帧完整后封总帧数与最后短块 | 成品与一次编码逐字节一致，重复完成只交付一份 | 完结途中退出不留可误认的半成品 | `npm run demo -- deliver` |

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
| 流式写块 | `domain/recorder.js`、`domain/journal-header.js`、`domain/encode-block.js`、`domain/block-layout.js` |
| 断点续录 | `domain/recover.js`、`domain/recorder.js`、`domain/journal-header.js`、`tools/file-store.js` |
| 完结交付 | `domain/recover.js`、`domain/recorder.js`、`domain/file-header.js`、`domain/open-blocks.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。专用测试套件留待后续开发。
