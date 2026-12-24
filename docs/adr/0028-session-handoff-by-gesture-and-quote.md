# 0028 会话移交只发 skill 手势与引用签

状态：已采纳（2026-11-30；2026-12-24 由 [ADR 0058](0058-single-voice-md-truth-and-voice-scope.md) 补充：按钮意图明确时可在输入框预填一句用户可改的请求句，任务 skill 注入内联稿件上下文。）

## 背景

工作台把两件事交给 DSH 会话：成稿（创作）与提炼腔调。此前的做法是**一条长提示词**——风格提炼的 prompt 有 800 余字指令（三条证据门槛、先观察再下规则、候选不激活、收尾清单），创作的 prompt 里带着引用块。指令与材料混在同一段文字里，带来三个后果：

- 措辞有两份真源：client 的 `openStyleSession` 一份、host 的 `buildStylePrompt` 一份，改一处就漂一处。
- 判断标准无法复用也无法测试：门槛写在拼 prompt 的字符串里，谁都能改，改坏了没有断言拦得住；同样的门槛在 `writing_desk_add_rule` 的参数描述里又复述一遍。
- 模型读到的是"用户写的散文"，而不是一份稳定的、可版本化的规矩。

同时，`/name` 手势在 DSH 宿主侧已经有确定行为：`agent/pre-step` 扫描 user 角色消息里以空白分隔的 `/name` 记号，交给 `skills.get` 渲染后注入该步。客户端只发纯文本，引用签的文字也在这段文本里。

## 决定

交给对话框的东西只有两种：

1. **skill 手势**：`prompt` 里一句 `/writing-desk-craft` 或 `/writing-desk-distill`，别的一概不写。
2. **引用签**：作品、创作会话、贴进来的正文、文件、风格卡名字，各自一枚签。签面给人看（标题、篇数、字数），签名带指针（workId、sessionId），材料由会话经工具现读。

指令一律写进 skill：`writing-desk-craft` 讲怎么写一篇，`writing-desk-distill` 讲怎么从写过的稿子里读出这个人的写法，`writing-desk-rules` 讲这个作者已经确认要遵守什么。工具的 JSON Schema 只讲**字段形状**（收什么、必填什么），判断标准不在工具描述里复述。

读不到输入面的旧宿主退回纯文本指针行（`[作品]《标题》(workId)`、`创作会话 (sessionId)`），手势与指针不变，材料照样由工具现读——降级只丢"签的渲染"，不丢功能。

## 后果

- 风格学习的材料改由 `writing_desk_style_material` 现读；host 不再提前拼 prompt，`style/learn` 路由与 `buildStylePrompt` 一起消失，材料预算、截断与"某篇只读到发布稿"的标注都留在 host 一侧（`buildStyleMaterial` 与 `collectStyleReadings`）。
- 测试从断言 prompt 字符串改为断言 skill 正文（`test/distill-skill.test.js`），门槛被删会当场红。
- 每条会话多注入一份 skill 全文（craft 约 2.3k 字，distill 约 1.6k 字）。这是确定性的价格：手势命中就整份注入，不靠模型判断。
- 新增一份 skill 契约：想改判断标准，改 skill；想改字段，改工具 schema。两处不再互相复述。

## 备选与取舍

- **提示词模板集中管理**：把散落的 prompt 收进一个模块。仍是散文，仍没有可检验的完成条件，也仍然不能被别的入口复用——只是把漂移的地方从两处收成一处。
- **客户端展开 skill 正文再塞进 prompt**：能立刻生效，但把 host 的手势判定绕开了（授权与日志都不再经过 `skills.get`），且与 DSH 的"客户端只发纯文本"约定相反。
- **材料继续塞进 prompt、只把指令搬进 skill**：prompt 仍会带上 6 万字的《material》，输入框里也就仍然是一大坨原文——这正是这次要消掉的东西。
