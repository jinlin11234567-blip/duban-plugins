# 插件机器人报告

- 时间：2026-12-18T16:51:12Z
- 清单编号（seq）：2
- 上架：364 个（皮肤 361、书库 3、读法包 0）
- 这次：新上架 0、更新 0、下架 0、待人工看 4
- 联网：12 个请求，1.5 MB，用时 18 秒

## 各来源

- 我们写的读法包：找到 4 个候选
- 我们挑的书库：找到 6 个候选
- base16 配色方案：找到 374 个候选
- EDRLab 书库登记：找到 1 个候选
- GitHub 上的插件：找到 0 个候选

## 书库

| 书库 | 来源 | 结果 | 说明 | 请求数 |
|---|---|---|---|---|
| 古腾堡计划（library.gutenberg） | 我们挑的书库 | 照旧 | 会连 *.gutenberg.org | 1 |
| 古腾堡计划（新版书目）（library.gutenberg-opds2） | 我们挑的书库 | 照旧 | 会连 *.gutenberg.org、*.pglaf.org | 1 |
| 互联网档案馆（library.internet-archive） | 我们挑的书库 | 没上 | 入口：连不上（网络错误） | 1 |
| 英文维基文库（library.wikisource-en） | 我们挑的书库 | 照旧 | 会连 *.ws-export.wmcloud.org | 1 |
| Feedbooks 公版书（library.feedbooks-pd） | 我们挑的书库 | 没上 | 入口：地址不存在了（404） | 1 |
| Standard Ebooks（library.standard-ebooks） | 我们挑的书库 | 没上 | 入口：要登录（服务器回 401） | 1 |

## 皮肤

通过 361 套 / 共 374 套。

没通过的，按原因：

- 正文的字和纸面对比度不够，至少要 7（13 套）：Brush Trees Dark、Brush Trees、Cupcake、dawnfox、Icy Dark、Nova、pandora、Rosé Pine Dawn、Sequoia Monochrome Dark、Sequoia Moonlight Dark、Sequoia Retro Dark、Swamp Light 等

## 读法包

| 读法包 | 来源 | 结果 | 说明 |
|---|---|---|---|
| 讲给孩子听（style.child@2026.12.18） | 我们写的读法包 | 待人工看 | 读法包要人工看过、用人工钥匙签名才能上架 |
| 辩论对手（style.debate@2026.12.18） | 我们写的读法包 | 待人工看 | 读法包要人工看过、用人工钥匙签名才能上架 |
| 费曼复述（style.feynman@2026.12.18.1） | 我们写的读法包 | 待人工看 | 读法包要人工看过、用人工钥匙签名才能上架 |
| 苏格拉底追问（style.socratic@2026.12.18.1） | 我们写的读法包 | 待人工看 | 读法包要人工看过、用人工钥匙签名才能上架 |

## GitHub 上的插件

没有找到打了 duban-plugin 标签的仓库。

## 待人工看

看过没问题的，在 Mac 上运行 `node robot/approve.mjs --repo . <编号> <版本>` 签名，下次机器人跑的时候就会上架。

- 讲给孩子听（style.child@2026.12.18）：读法包要人工看过、用人工钥匙签名才能上架
- 辩论对手（style.debate@2026.12.18）：读法包要人工看过、用人工钥匙签名才能上架
- 费曼复述（style.feynman@2026.12.18.1）：读法包要人工看过、用人工钥匙签名才能上架
- 苏格拉底追问（style.socratic@2026.12.18.1）：读法包要人工看过、用人工钥匙签名才能上架

## 备注

- 维基文库导出工具（ws-export）只给孟加拉文、英文、法文、旁遮普文、泰卢固文做了 OPDS 书目，没有中文，所以中文维基文库暂时收不进来
- Standard Ebooks 的完整书目要捐款会员才能用，公开部分不是 OPDS 书目，不收
- 法文维基文库的 OPDS 书目（Bon_pour_export.xml）一个文件 18 MB，读伴每次打开都要下这么大，不收；英文的 1 MB 左右，收
- 「古腾堡计划」：原来写的 m.gutenberg.org/ebooks.opds/ 现在跳转到 www.gutenberg.org，直接用 www 省一次跳转
- 「互联网档案馆」：2026-12 实测 bookserver.archive.org 握手就失败（archive.org 本身能开）；先留着，哪天恢复了会自动上架
- 「Standard Ebooks」：完整的 OPDS 书目要捐款会员才能用（服务器回 401）；公开的只有“最新 15 本”的普通 Atom 订阅，不是 OPDS 书目，读伴用不了，所以只能等检查不过、不上架
- 登记里的「Standard Ebooks」只有网页，没有机器能读的书目，不收
- 登记里的「Wikisource」只有网页，没有机器能读的书目，不收
- 登记里的「Librivox」只有网页，没有机器能读的书目，不收
- 登记里的「Project Gutenberg」和我们挑的书库是同一个网站，不重复收
- GitHub 上打了 duban-plugin 标签的仓库：0 个

## 各网站的请求数

- api.github.com：4
- codeload.github.com：1
- registry.thoriumreader.com：1
- www.gutenberg.org：1
- opds-test.pglaf.org：1
- bookserver.archive.org：1
- ws-export.wmcloud.org：1
- catalog.feedbooks.com：1
- standardebooks.org：1
