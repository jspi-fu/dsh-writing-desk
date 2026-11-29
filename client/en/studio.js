// 英文词典（studio）。key 是中文原文，value 是英文。
export const STUDIO = {
  // 状态和类型（util.js 里的 STATUS_LABEL、KIND_LABEL）

  // 平台

  // 风格分类（util.js 里的 STYLE_CATEGORIES）

  // 灵感墙首屏
  '灵感视图': 'Idea layout',
  '收进胶囊': 'Add to capsule',

  // 卡片
  '{kind}：{title}': '{kind}: {title}',

  // 素材接驳条（dock.jsx）
  '拖到这里，把素材写进对话': 'Drop here to add material to the conversation',

  // 作品编辑器（work-editor.jsx）：顶栏只答「哪篇 / 发出去」，左写右看（ADR 0024）
  '作品': 'Work',
  '作品编辑器': 'Work editor',
  '返回': 'Back',
  '正文写回这一篇': 'Write back to this work',
  '标题': 'Title',
  '封面文案': 'Cover text',
  '一句话顶在封面上': 'One line on the cover',
  '加封面': 'Add cover',
  '正文': 'Body',
  '正文从这儿开始……也可以先让 AI 起草': 'Start writing — or let the AI draft first',
  '正文从这儿开始。': 'Your body starts here.',
  '模板': 'Template',
  '提炼': 'Distill',
  '继续创作': 'Keep writing',
  '回到上次对话': 'Last conversation',
  '回到更早的对话 {n}': 'Earlier conversation {n}',
  '新建对话': 'New conversation',
  '这个版本还不支持回到旧对话，已新建一个': 'This version cannot reopen old conversations, so a new one was started',
  '排版风格': 'Layout style',
  '格式工具': 'Formatting',
  '加粗': 'Bold',
  '斜体': 'Italic',
  '删除线': 'Strikethrough',
  '一级标题': 'Heading 1',
  '二级标题': 'Heading 2',
  '三级标题': 'Heading 3',
  '引用': 'Quote',
  '行内码': 'Inline code',
  '列表': 'List',
  '任务': 'Task list',
  '预览形态': 'Preview shape',
  '手机': 'Phone',
  '桌面': 'Desktop',
  '编辑': 'Write',
  '预览': 'Preview',
  '编辑与预览': 'Write or preview',
  '已保存': 'Saved',
  '未保存': 'Unsaved',
  '有冲突': 'Conflict',
  '这篇作品在别处更新过': 'This work was updated elsewhere',
  '载入新版（丢掉我这边的改动）': 'Load the new version (my edits are lost)',
  '保留我的（覆盖会话刚写的）': 'Keep mine (overwrite what the conversation wrote)',
  '发布': 'Publish',
  '发布到以下平台': 'Publish to',
  '发布中…': 'Publishing…',
  '发布任务已发出，正在等待平台回执': 'Publish task sent. Waiting for platform receipts.',
  '已发出，正在等待平台回执。可以关闭此窗，结果会同步到作品。': 'Sent. Waiting for platform receipts. You can close this window; results will sync to the work.',
  '先写正文再发布': 'Write the body before publishing',
  '发布成功后记一笔已发布；可在设置里关掉自动归档。': 'Published works are marked published; turn off auto-archive in settings.',
  '选择平台': 'Pick platforms',
  '平台': 'Platforms',
  '自建站': 'Self-hosted sites',
  '选择自建站': 'Pick a self-hosted site',
  '更多': 'More',
  '更多发布目标': 'More publish targets',
  '站点未连接,请在扩展账号页检查': 'Site not connected. Check the accounts page in the extension.',
  '平台未登录,请在扩展账号页登录': 'Not signed in. Sign in from the accounts page in the extension.',
  '已到草稿箱': 'In drafts',
  '发布失败': 'Publish failed',
  '预览封面': 'Preview cover',
  '还没有封面。': 'No cover yet.',
  '删除作品': 'Delete work',
  '这篇没有登记来源。': 'No sources recorded for this work.',
  '字': ' word{s}',
  '收起': 'Collapse',

  // 作品页（content.jsx）：未发布清单 / 归档作品集两个页签（ADR 0023）
  '未发布': 'Unpublished',
  '归档': 'Archive',
  '归档作品': 'Archive work',
  '作品页签': 'Work tabs',
  '写一篇': 'Write one',
  '还没有未发布的作品。': 'Nothing unpublished.',
  '发布过的作品会收在这里。': 'Published works collect here.',
  '有改动·未重新发布': 'Changed · not republished',
  '去草稿箱': 'Open drafts',
  '删除《{title}》？来源素材会留着，还能再成稿。': 'Delete “{title}”? Its sources stay and can start a new work.',

  // 编辑界面（点开一条灵感进入的地方）
  '编辑灵感': 'Edit idea',
  '删除这条灵感': 'Delete this idea',
  '打开草稿': 'Open draft',
  '这篇作品在别处更新过（你手上是第 {base} 版，现在是第 {rev} 版）': 'This work was updated elsewhere (you have v{base}, it is now v{rev})',
}
