# 读伴插件市场（duban-plugins）

这里是读伴（一个帮人深度阅读的 Mac 软件）的插件市场：
一份签了名的插件清单 `index.json`、每个插件的文件 `plugins/<编号>/<版本>/plugin.json`，以及每天检查插件的机器人 `robot/`。

读伴只认这份清单：签名对不上、文件指纹对不上、内容不合规矩的，一律不装。

## 有哪些插件

只有五种，都是“只有设置、没有程序”的插件，每一项都能由程序逐条核对：

| 种类 | 是什么 | 谁来批准 |
|---|---|---|
| 主题 `skin` | 一组 14 个颜色（纸、字、强调色……），可以再配一种系统自带的字体和行距 | 机器人检查通过就上架 |
| 字体 `font` | 一个可以自由转发的字体：从哪儿下载、指纹、许可证、几个样字 | **必须有人看过、用人工钥匙签名** |
| 书库 `library` | 一个免费公版书的 OPDS 书目地址（或者维基文库），加上它会连哪些网站 | 机器人检查通过就上架 |
| 词典 `dict` | 一本可以自由转发的离线词典：从哪儿下载、指纹、许可证、出处和版本、使用说明全文 | **必须有人看过、用人工钥匙签名** |
| 读法包 `readingStyle` | 一段话，告诉读伴的伙伴换一种方式和你讨论（比如追问、复述），可以带几个快问按钮 | **必须有人看过、用人工钥匙签名** |

为什么读法包要人看：它只是文字，但它改的是 AI 怎么和读者说话。有没有夹带“引导读者去某个网站”“套读者的话”这类坏心思，程序判断不了。
为什么字体要人看：下载地址是不是官方的、许可证是不是真的允许转发，要有人去看一眼。
为什么词典要人看：几十万条的内容程序看不出对错；能不能转发、能不能改、要保留哪些说明，也要有人读过授权原文。

## 怎么把你的插件放进来

1. 在你的 GitHub 公开仓库根目录放一个 `duban-plugin.json`（不超过 64 KB），格式见下面。
2. 给仓库打上标签（topic）`duban-plugin`。
3. 仓库要有许可证，并且在允许名单里：MIT、Apache-2.0、BSD-2-Clause、BSD-3-Clause、ISC、0BSD、CC0-1.0、CC-BY-4.0、Unlicense、MPL-2.0；放字体的仓库还可以是 OFL-1.1；放词典的仓库只能是 MIT、CC0-1.0、CC-BY-4.0、CC-BY-SA-3.0、CC-BY-SA-4.0、CC-BY-ND-3.0-TW。
4. 机器人每天（UTC 3:00）会找到它、检查、合格的自动上架；读法包、字体、词典进“待人工看”。结果写在 `REPORT.md`。

改了内容一定要改 `version`（版本号只能往上走）；内容变了版本号没变，机器人不收新的。

### `duban-plugin.json` 的格式

共同的部分：

```json
{
  "format": 1,
  "id": "skin.my-theme",
  "type": "skin",
  "version": "1.0.0",
  "name": "我的主题",
  "author": "你的名字",
  "description": "一句话介绍",
  "homepage": "https://github.com/你/你的仓库",
  "license": "MIT"
}
```

- `id`：小写字母、数字、点和短横线，开头写种类，比如 `skin.xxx`、`font.xxx`、`library.xxx`、`style.xxx`。
- 只能有上面这些项，再加上和种类同名的那一块；多一项都不收。

主题（`skin`）：

```json
"skin": {
  "base": "light",
  "colors": {
    "paper": "#f8f5ec", "ink": "#1f1d19", "ink-soft": "#6e6656", "ink-faint": "#8f8672",
    "line": "#d9d1bc", "surface": "#efeadd", "surface-2": "#e4ddca",
    "accent": "#2c5d93", "accent-soft": "#dfe3e3", "sel": "#e6ecf2", "hl": "#f3e7bd",
    "ok": "#3d6e2f", "bad": "#a8432f", "on-accent": "#ffffff"
  }
}
```

要看得清：正文和纸面的对比度至少 7，次要的字至少 4.3，按钮上的字至少 4.5……（全部标准见 `robot/rules.mjs` 的 `SKIN_CONTRAST`）。

还可以加一块 `typography`（两项都可以不写），读者自己选过字体或行距的，以读者的为准：

```json
"typography": { "font": "songti", "lineHeight": 1.9 }
```

- `font` 只能是 Mac 自带的几种：`songti`（宋体）、`kaiti`（楷体）、`fangsong`（仿宋）、`heiti`（黑体）、`yuanti`（圆体）。
- `lineHeight` 在 1.4 到 2.4 之间。

字体（`font`）：

```json
"font": {
  "family": "字体显示的名字",
  "copyright": "版权声明",
  "licenseUrl": "https://……/OFL.txt",
  "file": {
    "urls": ["https://cdn.jsdelivr.net/gh/……@<提交号>/Font.ttf"],
    "sha256": "……", "size": 1234567, "format": "truetype"
  },
  "sample": { "text": "几个样字", "width": 400, "height": 100, "path": "M10 10H90V90H10Z" }
}
```

- 许可证要允许转发（比如 OFL-1.1），`licenseUrl` 打得开、里面真的是它。
- 下载地址只能在 `robot/rules.mjs` 的 `FONT_HOSTS` 名单里，固定到一次提交，内容变了指纹就对不上。
- `sample.path` 是样字的轮廓，只能有画线的坐标：读者装之前能看到字长什么样，不用先下载。

词典（`dict`）：

```json
"dict": {
  "from": "en", "to": "zh",
  "title": "词典的名字", "edition": "版本", "copyright": "署名那一行，原样显示",
  "licenseUrl": "https://……/LICENSE",
  "notice": "使用说明全文（可以不写，最多 3000 字）",
  "entries": 12345,
  "samples": [{ "word": "词", "text": "它的释义开头那一段" }],
  "file": {
    "format": "duban-dict-1", "size": 1234567, "sha256": "整个文件的",
    "parts": [{ "urls": ["https://cdn.jsdelivr.net/gh/……@<提交号>/x.dict.1"], "size": 1234567, "sha256": "这一段的" }]
  }
}
```

- `from` 是查英文（`en`）还是中文（`zh`），释义只收中文的。
- 文件格式 `duban-dict-1` 的布局写在 `robot/dictformat.mjs` 开头，用 `robot/lib/dictwrite.mjs` 的 `writeDict` 写。
- 每段不超过 19 000 000 字节（jsDelivr 单个文件上限 20 MB），1～4 段，合起来不超过 40 MB；下载地址的规矩和字体一样。
- 授权不许改内容的，词条要和原文一字不差；读伴显示释义时也不会转成简体。

书库（`library`）：

```json
"library": {
  "url": "https://books.example.org/opds/",
  "domains": ["*.example.org"],
  "lang": ["zh", "en"]
}
```

- `url` 必须是 https 的 OPDS 书目（OPDS 1 的 Atom 或 OPDS 2 的 JSON）。
- `domains` 写清楚会连哪些网站（书目、下载、搜索都算），最多 8 个；读伴只让它连这些。
- 维基文库（`"kind": "wikisource"`）不走 OPDS：`url` 写 `https://xx.wikisource.org/`，`domains` 只写它自己，可以带一份挑好的书单 `shelves`。

读法包（`readingStyle`）：

```json
"readingStyle": {
  "label": "慢慢读",
  "prompt": "回答照常分【书里】【补充】，引原话用「」，一字不改。……",
  "hint": "一句话介绍",
  "asks": [{ "label": "打个比方", "ask": "用一个生活里的比方讲讲这句话。" }]
}
```

- `prompt` 最多 1200 字，不能有网址、邮箱。
- `asks` 可以不写，最多 4 个：读者点一句时多出来的按钮，点了就把 `ask` 那句话问出去。
- 要守读伴的规矩：书里的内容放在【书里】、自己的补充放在【补充】，引原话用「」一字不改（读伴会去书里核对）。

## 机器人检查什么

- **书库**：https、不在盗版名单里、连得上、真的是 OPDS 书目、不要登录；几层之内找得到书；抽一本真的下载下来，看是不是书、带不带加密锁（DRM）；会连的网站都申报了、不超过 8 个；抽样的书如果大多是近 50 年出版的新书，不自动上架，进“待人工看”。每个书库每次最多发 10 个请求，同一个网站两次请求至少隔 2 秒。
- **维基文库**：接口能用；书单里每一页都在（缺一两个照样上架，缺了哪几个写在报告里，缺超过三分之一就不过）；抽一部书取首页和一章，看有没有正文。每次只发几个请求。网站嫌请求太快时按它说的时间等一等再试。
- **主题**：许可证、格式、颜色看不看得清、字体和行距合不合规矩。
- **字体**：真的下载一遍，核对大小、指纹和文件格式；其余的下载地址看连不连得上；许可证全文打得开、确实是那一种。同一个字体 7 天内核对过就不重下。然后等人工看。
- **词典**：每一段真的下载一遍，核对每段和拼好的整个文件的大小、指纹；打开来从头到尾看一遍（词条数、出处和登记的一样，每一条都解得开、没有隐形的怪字符），抽几个词查得到；许可证在名单里、全文打得开。同一个版本 7 天内核对过就不重下。然后等人工看。
- **读法包**：格式、长度、没有网址；然后等人工看。
- **已上架的**每天复查：连不上这种临时问题连续 7 天才下架；要登录的当天下架；出现加密锁、查出盗版的当天停用。

## 不收什么

- **不收盗版书源**，不收“影子图书馆”，不收需要破解加密锁（DRM）的东西。读伴本身也不做任何解密。
- 不收带程序、带样式代码、带网址跳转的插件。
- 不再收 base16 那几百套写代码用的配色（2026 年 12 月撤掉，换成了我们自己配的阅读主题）；已经装了的照常能用。以后要撤掉哪一类，写进 `robot/retired.mjs` 就行。

## 发现问题怎么办

发现某个插件有问题（盗版、看不清、读法包不对劲……），请在这个仓库开一个 Issue，写上插件编号和你看到的情况。查实以后会把它放进清单的下架列表（`revoked`），已经装了的读者那边也会停用。

## 维护的人怎么用

```
node robot/run.mjs --out .                       # 跑一遍（要环境变量 DUBAN_AUTO_KEY）
node robot/run.mjs --out /tmp/x --dry            # 试跑：不签名
node robot/run.mjs --out /tmp/x --offline robot/fixtures/offline --dry   # 用假数据跑，不联网
node robot/keygen.mjs [--keychain duban-plugins-human]                    # 生成钥匙
node robot/approve.mjs --repo . <编号> <版本>      # 人工看过以后签名（在 Mac 上，钥匙在钥匙串里）
node robot/approve.mjs --repo . dict.ecdict <版本> --dict-file ecdict-39cfb96.dict   # 词典：多打印出处、授权、使用说明和随机 10 条
node robot/builddict.mjs ecdict --src ecdict.csv --notice LICENSE --out <目录>       # 从原始数据做词典（下载地址和指纹写在脚本里）
node robot/builddict.mjs moe-revised --src <zip> --notice <odt> --out <目录>
node robot/devmarket.mjs --out /tmp/m --auto-key <种子> --human-key <种子> [--bad <情形>]   # 给读伴的测试造假市场
npm test                                         # 自测（不用装任何依赖）
```

两把钥匙：自动钥匙（GitHub Secret `DUBAN_AUTO_KEY`）签清单；人工钥匙只在维护者的 Mac 钥匙串里，签读法包、字体和词典。两把公钥写在 `keys.json`，也内置在读伴里。自动钥匙就算泄露，也伪造不出“人工看过”的读法包、字体和词典。

`sources/` 里是我们自己做的：`themes`（主题）、`fonts`（字体）、`dicts`（词典）、`reading-styles`（读法包）和 `seeds.json`（我们挑的书库）。

词典文件不在主分支里，放在单独的 `dicts` 分支（和主分支没有共同历史），`sources/dicts/*.json` 的下载地址写死那个分支上的提交号。原因：jsDelivr 只放行“这个版本总共不超过 50 MB”的仓库，词典进了主分支，整个市场的备用地址都会打不开。词典文件要一字节不差地重做，得用同一版 Node（现在这两本是 v22.23.3 做的）：不同版本带的压缩库不一样，内容一样、压出来的字节不一样。

机器人推完新清单会请 jsDelivr（读伴连不上 GitHub 时用的镜像）重新取一遍 `index.json` 和 `index.json.sig`。

---

## English (short)

This is the plugin market for **Duban (读伴)**, a Mac app for deep reading. It contains a signed index (`index.json` + Ed25519 signature `index.json.sig`), plugin files, and a daily robot that finds and checks plugins.

Plugins are data only (no code): **themes** (14 contrast-checked colors, optionally a built-in font and line height), **fonts** (a freely licensed font pinned by SHA-256), **libraries** (a public-domain OPDS catalog or Wikisource, plus the domains it uses), **reading styles** (a short prompt, optionally with quick-question buttons), and **dictionaries** (a freely redistributable offline dictionary, pinned by SHA-256, shown verbatim). Fonts, reading styles and dictionaries must be reviewed and signed by a human.

To submit: put a `duban-plugin.json` (≤ 64 KB, format above) at the root of a public GitHub repo with an allowed license (OFL-1.1 is accepted for fonts), and add the topic `duban-plugin`. Bump `version` whenever the content changes.

We do **not** accept pirate sources, shadow libraries, or anything involving DRM removal. To report a problem, open an issue with the plugin id.
