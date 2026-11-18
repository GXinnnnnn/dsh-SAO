# dsh-SAO 1.0.6 液态玻璃光学升级

这轮实现独立编写，研究开源实现中的光学方法，没有引入这些项目的代码、资源或运行依赖。Three.js / Drei 是成熟的光学参考；其他液态玻璃项目主要作为浏览器效果演示对照。

## 光学与显示

- 现有圆角边界和椭圆角距离场决定真实轮廓、边缘方向及拼接开口。
- 截面采用独立推导的 `h(s)=(1-(1-s)^4)^.25`，其导数在内侧接到平整中心。边缘使用 Snell 折射，折射率 1.5；限制轮廓尖端斜率和最大位移。
- 中心不再整块放大或鼓起；背景内容依然对齐。前景 DOM 文字不参与折射。
- 高光由边缘方向决定。主光采用六次方向瓣，反向仅保留更弱的八次反射瓣；去掉与方向无关的白色 crest 和整圈 Fresnel 染白。反射保留背景色相，使用有上限的混合而非直接叠加白光，减少长顶栏上的泛白框。
- 降低宽肩部的覆盖率，让弯折后的背景承担边缘形态；窄而有方向的反光体现厚度。平整中心、Snell 折射位移和色散上限保持不变。
- 色散仅发生在弧形边缘，总红蓝通道间距不超过 0.85 CSS px。中心最多一次纹理采样，色散带最多三次。
- CSS 继续负责底色、透明度与文字可读性。磨砂玻璃、设置窗口共用玻璃和个人设置保持原有行为。

## 页面归属与性能边界

折射只读取显式传入、当前可见且已校验的本地壁纸。非会话页面、嵌套弹窗、Browser 内容或无法确认背景归属的区域使用当前页面的原生 CSS 背景模糊及细高光。启动动画独立管理自己的透明层，不参与普通窗口玻璃。

保留一个共享 WebGL2 上下文；每个表面最多 180,000 后备像素、最长边 1024、DPR 上限 1.5，最多 12 个表面。因此一次全部变脏的最坏批次仍可能包含约 216 万像素与 12 次 GL→2D 拷贝，这不是总预算只有 18 万像素。静止状态不持续绘制；渲染键缓存和滚动 30Hz 节流保留。

新增完全透明/不透明表面的 CPU 剔除，以及仅边缘表面的中心片元提前退出。复杂边缘比旧版增加最多两次采样；最终表现仍取决于表面数量、尺寸和 GPU。CPU 提交/拷贝时间与 GPU 执行时间需要分别报告。

## 苹果官方设计依据

2026-11-11 阅读 Apple WWDC25 的 [Meet Liquid Glass](https://developer.apple.com/videos/play/wwdc2025/219/) 与 [Get to know the new design system](https://developer.apple.com/videos/play/wwdc2025/356/) 正式讲解：以 lensing 集中和弯折背景光，反光随形状与光源方向变化；工具栏应清理额外背景和描边，避免多个玻璃层重复叠加；文字与控件保持在光学层上方。

本插件采用浏览器内独立编写的近似实现，不包含 Apple 原生材质代码，也不宣称与系统 Liquid Glass 像素一致。固定方向光不引入跟随指针的持续动画。当前顶栏按实际 DOM 样式逐层检查，已拼接顶栏不再额外加一圈 CSS 光框；键盘焦点与选中状态仍各自表达交互语义。

## 已检查的上游源码与许可证

2026-11-11 检查以下固定提交的实际实现及 MIT 许可证；未来若复制实现代码，仍须保留相应完整许可证及继承来源。本轮只研究方法，现有 ACG 改编来源的声明继续保留在 `THIRD_PARTY_NOTICES.md`。

| 参考 | 固定源码 | 本轮取舍 |
| --- | --- | --- |
| Three.js | [transmission shader](https://github.com/mrdoob/three.js/blob/b5a9e5730f6122498e187da8f7cdedd4358f5aa0/src/renderers/shaders/ShaderChunk/transmission_pars_fragment.glsl.js) · [MIT](https://github.com/mrdoob/three.js/blob/b5a9e5730f6122498e187da8f7cdedd4358f5aa0/LICENSE) | 研究 Snell / Fresnel / RGB 折射率；不引入场景缓冲和粗糙度多次采样 |
| Drei | [MeshTransmissionMaterial](https://github.com/pmndrs/drei/blob/bf6f4addf47467d3885de272d94ca5127f6ef68f/src/core/MeshTransmissionMaterial.tsx) · [MIT](https://github.com/pmndrs/drei/blob/bf6f4addf47467d3885de272d94ca5127f6ef68f/LICENSE) | 研究共享输入缓冲和零色散快速路径；不引入 useFrame 和离屏场景 |
| Rdev | [component/filter](https://github.com/rdev/liquid-glass-react/blob/ac48eab18d1f7f444ae30002d240cae29c863a21/src/index.tsx) · [MIT](https://github.com/rdev/liquid-glass-react/blob/ac48eab18d1f7f444ae30002d240cae29c863a21/LICENSE) | 保持前景文字与变形背景分离；使用自己的真实边缘遮罩 |
| Shuding | [liquid-glass.js](https://github.com/shuding/liquid-glass/blob/a2d2e847f793430e3409a52927af815a23f4d372/liquid-glass.js) · [MIT](https://github.com/shuding/liquid-glass/blob/a2d2e847f793430e3409a52927af815a23f4d372/LICENSE) | 研究距离场；避免 CPU 位移贴图的量化与生命周期问题 |
| Dashersw | [container.js](https://github.com/dashersw/liquid-glass-js/blob/78cb6ccb0b9987bb60a88b14ccbd13a9e6e8ab2a/container.js) · [MIT](https://github.com/dashersw/liquid-glass-js/blob/78cb6ccb0b9987bb60a88b14ccbd13a9e6e8ab2a/LICENSE) | 研究边缘距离带；不使用文档截图、连续 RAF 或高采样模糊 |

[Kube 的截面文章](https://kube.io/blog/liquid-glass-css-svg/)提供数学解释，但未找到其仓库的代码许可，因此不复制实现。其 SVG 位移范围说明应以 [MDN 的公式](https://developer.mozilla.org/en-US/docs/Web/SVG/Reference/Element/feDisplacementMap)为准：`scale * (channel - .5)`，范围约为 `±scale/2`。

## 1.0.6 输入区与右栏补充（2026-11-18）

对照本地 ACG-album 1.2.3（提交 `3d89483acd4ac595068881b8745986e82bd7f903`）的 `src/ui/liquid-glass.css`：其液态／磨砂材质始终保留真实 DOM 背景模糊，sticky 栏在整个外壳上扩散一次，GPU 仅补充图片代理光学层。本轮研究这一分工，没有复制新代码、SVG 或增加依赖；已有 ACG MIT 来源声明继续保留。

普通输入、Agent 反问卡片与 Better Sidebar 侧聊采用同一 COMPOSER：按请求的透明度直接填色，仅在半透明时从场景背板扣除重叠底色：孔的圆角轮廓向内退一个物理像素，避免孔与输入框外缘分别抗锯齿后露出深色底层；原 host 的百分比圆角与 CSS 重叠缩放先解析，再偏移轮廓。全透明、全不透明端点不挖孔，全透明直接展示自然场景，原输入框的尺寸、焦点和工作区提示保持原样。输入层对背景文字实际提供请求 alpha 的局部遮盖，不再使用主区／右区的补偿填色。当前默认透明度为 20%（alpha 0.80），已有保存值保持有效。液态 blur 为 `max(sceneBlur,24×composerOpacity)`，磨砂为 `max(sceneBlur,32×composerOpacity)`；默认分别 19.2px／25.6px，完全透明和完全不透明端点省去滤镜。原有较大的场景 blur 保留。

填色和滤镜落在外壳 border-box，内部输入、选项与工具条不重复模糊。COMPOSER 的 GPU 只绘制光学边缘，避免清晰壁纸代理覆盖扩散中心。光学采样也叠加输入层的请求 alpha 与实际材质底色，避免把未经调和的深色壁纸重新画成边缘暗线；材质 RGB 使用既有 1px Canvas 解析器读取不透明 CSS 颜色，最多缓存 16 种颜色，不读取 DOM 内容。输入区关闭多余的通用浮卡外投影，原生焦点与工作区提示保留。共享 GPU 的数量、像素上限、事件驱动和缓存机制维持原有边界。背景 DOM 不会被截图或读回。

右栏中性卡片继续经过原有嵌套 alpha 补偿。变更区的可见 sticky 工具条和遮盖预览内容的文件树 overlay 添加局部 12px CSS 扩散；Browser、代码编辑器、终端、差异与文档像素不加入中性组件选择器。任务详情浮窗始终使用实际页面背板。CSS 合成开销独立于 GPU 像素预算，本轮未测量帧率或实际文字合成对比度；静态源码复核与纯逻辑回归不能替代真实 GUI 的视觉验证。

## 1.0.6 液态边缘与拼接修订（2026-11-18）

用户反馈边线在透明度 0–100% 仍出现，因此不再将 GPU 原始壁纸叠色当作端点问题的充分解释。旧场景孔与 host 外轮廓独立抗锯齿时，在边界覆盖率 `c`、场景 alpha `A` 下，源上叠加会比连续背板少 `A×c×(1-c)` 的遮盖；缩孔保留边缘承托用于修正这一结构问题。它是源码与合成模型推导，尚未在实际 GUI 重现用户的像素。原生 InputBar 的 `.5px` elevation stroke 在带 `data-composer-card` 的同一外壳，由现有 host shadow 覆盖直接消除；不再额外强清无相应阴影消费者的编辑器内层。

参考 [Glasswork 固定版本](https://github.com/kubai087/glasswork/tree/4f0b6744b898b3a9b98fbd913ab24fdb83c53162) 的原生模糊、静止中心与局部高光分工，只研究材料方法，没有复制或运行其代码、引入依赖或媒体。没有采用上游的深色细描边。当前独立 Snell shader 对 `edgeOnly` 液态输入／右栏背板／扩散 Context 使用更窄的 12px bevel／18px shoulder，折射厚度最高 24px、红蓝总色散最高 0.36 CSS px；移除整圈 alpha 铺底，外轮廓先淡出清晰壁纸采样，内部以更宽的方向性 crest 提示体积，降低背光侧暗化并去掉该分支的 echo 暗环。普通全镜面路径保持原参数，磨砂填色与模糊公式不变。中心在法线与纹理读取前早退；纹理读取仍最多三次、GPU 预算与事件驱动策略未增加，不能据此宣称实测耗时或帧率改善。

本次通过 77 项纯逻辑用例及 JavaScript 语法检查，覆盖透明度端点和分数 DPR 策略；没有连通的浏览器检查工具，未验证真实 SVG 抗锯齿、GLSL 编译、界面像素、对比度或性能，不能将源码修正描述成已实测消除用户截图中的黑线。

## 1.0.6 独立输入材质与本机字体（2026-11-18）

会话液态表面的默认透明度为 50%（`liquidOpacity=0.50`），与会话背景透明度分开存储；已有显式值保留。输入区独立选择液态或磨砂，各自记忆透明度，默认均为 20%（alpha 0.80）；主区与右区材质关闭或切换时，输入区仍按自身选择显示。材质路由覆盖主会话输入、右栏侧聊和提问卡片。磨砂、液态的输入扩散公式和边缘拼接策略不变，设置预览按输入自身材质计算。字体默认使用系统默认字体，不指定思源黑体等第三方字体作为优先回退，其他字体由用户主动选择本机安装字体；不分发、下载字体文件。该修订没有修改启动文件或液态 shader。新增回归检查偏好保存、切换、复原与预览 helper，不代表当前 GUI 已完成视觉核验。

## 验证

以下是已有测试的覆盖说明，不表示本轮重新运行了这些浏览器套件。

`tests/liquid-optics-browser.test.mjs` 使用真实 WebGL，对照升级前源码的网格/壁纸合成结果，检查中心、边缘、明暗配色、圆角和拼接、透明度端点、缓存、上下文恢复及资源清理。页面归属、启动透明层和设置滚动由已有回归继续保护。像素回读只用于测试，产品运行不读取聊天或 DOM 像素。
