// 退休的来源：以前收过、现在整个不要了的。
//
// 和“下架”（清单的 revoked）不是一回事：下架是这个插件有问题，读者那边会看到说明、有的还会被停用；
// 退休只是市场里不再摆了——已经装了的读者照常用，所以绝不写进 revoked。
// 机器人每次跑都按这张表把清单里、plugins/ 里、状态文件里属于它们的东西清掉（清干净以后就什么也不做）。
// 以后再撤掉哪个来源，在这里加一行就行，不用改别处。

export const RETIRED = [
  // 2026-12-19 撤掉：base16 是给写代码的人配的颜色，几百套摆在市场里，读书的人挑不出来，换成了十来套中文名的阅读主题
  { kind: "base16", idPrefix: "skin.base16-", name: "base16 配色方案", what: "旧配色", unit: "套" },
];

/** 清单里的一项是不是退休来源的 */
export function retiredEntry(e) {
  return RETIRED.find((r) => e?.source?.kind === r.kind) || null;
}

/** 状态文件里的一条记录是不是退休来源的。没查过关的旧记录里没写来源，只能按编号的开头认 */
export function retiredState(id, item) {
  return RETIRED.find((r) => (item?.sourceKind ? item.sourceKind === r.kind : id.startsWith(r.idPrefix))) || null;
}
