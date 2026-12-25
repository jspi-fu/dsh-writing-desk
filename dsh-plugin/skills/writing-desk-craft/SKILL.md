---
name: writing-desk-craft
description: 创作入口：写或改图文、继续作品、完成稿件时，按本次意图与稿件状态选择任务；作者腔调用 writing-desk-rules。
---

# 创作入口

先读[稿件上下文](../shared/context.md)，定位当前稿与本次授权，再选择最贴近请求的一项任务。每项任务也可独立调用，不要求按表逐项执行。

| 本次要做什么 | 加载任务 |
| --- | --- |
| 明确目的、判断或边界，现有材料缺关键输入 | `writing-desk-intent` |
| 从素材成稿、续写或把文章写完 | `writing-desk-write` |
| 只看问题、核对意图或重新审读 | `writing-desk-review` |
| 优化、处理审读发现或改选段 | `writing-desk-polish` |
| 明确要求封面、配图或视觉方案 | `writing-desk-visual` |
| 为另一平台或站点改写 | `writing-desk-rewrite` |
| 从作品、原文或对话提炼长期写法 | `writing-desk-distill` |

“继续”没有指定动作时，结合 `hasIntent`、`hasArticle`、`hasReview`、`reviewStale`、`pendingInputs` 与用户最近反馈选下一项有用工作：有文可改就接着改，有关键缺口才补意图。`sourceChanged` 只是平台稿来源变化的提示，由本次请求决定是否重写。

「改成另一平台风格」或「发到另一平台」走 `writing-desk-rewrite`，不走 `writing-desk-polish` 覆盖当前稿。

完成类请求可以在授权范围内完成、自检、修正复审后一次写回；单独审读停在报告。收尾说明实际做了什么、写进哪份稿、仍缺什么，留下可核验的结果，不设置逐阶段人工确认。
