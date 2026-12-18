# 读伴插件市场（duban-plugins）

这里是读伴（一个帮人深度阅读的 Mac 软件）的插件市场：
一份签了名的插件清单 `index.json`、每个插件的文件 `plugins/<编号>/<版本>/plugin.json`，以及每天检查插件的机器人 `robot/`。

读伴只认这份清单：签名对不上、文件指纹对不上、内容不合规矩的，一律不装。

## 有哪些插件

第一期只有三种，都是“只有设置、没有程序”的插件，每一项都能由程序逐条核对：

| 种类 | 是什么 | 谁来批准 |
|---|---|---|
| 皮肤 `skin` | 一组 14 个颜色（纸、字、强调色……），只能是 `#rrggbb` | 机器人检查通过就上架 |
| 书库 `library` | 一个免费公版书的 OPDS 书目地址，加上它会连哪些网站 | 机器人检查通过就上架 |
| 读法包 `readingStyle` | 一段话，告诉读伴的伙伴换一种方式和你讨论（比如追问、复述） | **必须有人看过、用人工钥匙签名** |

为什么读法包要人看：它只是文字，但它改的是 AI 怎么和读者说话。有没有夹带“引导读者去某个网站”“套读者的话”这类坏心思，程序判断不了。

## 怎么把你的插件放进来

1. 在你的 GitHub 公开仓库根目录放一个 `duban-plugin.json`（不超过 64 KB），格式见下面。
2. 给仓库打上标签（topic）`duban-plugin`。
3. 仓库要有许可证，并且在允许名单里：MIT、Apache-2.0、BSD-2-Clause、BSD-3-Clause、ISC、0BSD、CC0-1.0、CC-BY-4.0、Unlicense、MPL-2.0。
4. 机器人每天（UTC 3:00）会找到它、检查、合格的自动上架；读法包进“待人工看”。结果写在 `REPORT.md`。

改了内容一定要改 `version`（版本号只能往上走）；内容变了版本号没变，机器人不收新的。

### `duban-plugin.json` 的格式

共同的部分：

```json
{
  "format": 1,
  "id": "skin.my-theme",
  "type": "skin",
  "version": "1.0.0",
  "name": "我的皮肤",
  "author": "你的名字",
  "description": "一句话介绍",
  "homepage": "https://github.com/你/你的仓库",
  "license": "MIT"
}
```

- `id`：小写字母、数字、点和短横线，开头写种类，比如 `skin.xxx`、`library.xxx`、`style.xxx`。
- 只能有上面这些项，再加上和种类同名的那一块；多一项都不收。

皮肤（`skin`）：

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

读法包（`readingStyle`）：

```json
"readingStyle": {
  "label": "慢慢读",
  "prompt": "回答照常分【书里】【补充】，引原话用「」，一字不改。……",
  "hint": "一句话介绍"
}
```

- `prompt` 最多 1200 字，不能有网址、邮箱。
- 要守读伴的规矩：书里的内容放在【书里】、自己的补充放在【补充】，引原话用「」一字不改（读伴会去书里核对）。

## 机器人检查什么

- **书库**：https、不在盗版名单里、连得上、真的是 OPDS 书目、不要登录；几层之内找得到书；抽一本真的下载下来，看是不是书、带不带加密锁（DRM）；会连的网站都申报了、不超过 8 个；抽样的书如果大多是近 50 年出版的新书，不自动上架，进“待人工看”。每个书库每次最多发 10 个请求，同一个网站两次请求至少隔 2 秒。
- **皮肤**：许可证、格式、颜色看不看得清。base16 配色方案（[tinted-theming/schemes](https://github.com/tinted-theming/schemes)，MIT）会自动换算成读伴的皮肤，看不清的不收。
- **读法包**：格式、长度、没有网址；然后等人工看。
- **已上架的**每天复查：连不上这种临时问题连续 7 天才下架；要登录的当天下架；出现加密锁、查出盗版的当天停用。

## 不收什么

- **不收盗版书源**，不收“影子图书馆”，不收需要破解加密锁（DRM）的东西。读伴本身也不做任何解密。
- 不收带程序、带样式代码、带网址跳转的插件。

## 发现问题怎么办

发现某个插件有问题（盗版、看不清、读法包不对劲……），请在这个仓库开一个 Issue，写上插件编号和你看到的情况。查实以后会把它放进清单的下架列表（`revoked`），已经装了的读者那边也会停用。

## 维护的人怎么用

```
node robot/run.mjs --out .                       # 跑一遍（要环境变量 DUBAN_AUTO_KEY）
node robot/run.mjs --out /tmp/x --dry            # 试跑：不签名
node robot/run.mjs --out /tmp/x --offline robot/fixtures/offline --dry   # 用假数据跑，不联网
node robot/keygen.mjs [--keychain duban-plugins-human]                    # 生成钥匙
node robot/approve.mjs --repo . <编号> <版本>      # 人工看过以后签名（在 Mac 上，钥匙在钥匙串里）
node robot/devmarket.mjs --out /tmp/m --auto-key <种子> --human-key <种子> [--bad <情形>]   # 给读伴的测试造假市场
npm test                                         # 自测（不用装任何依赖）
```

两把钥匙：自动钥匙（GitHub Secret `DUBAN_AUTO_KEY`）签清单；人工钥匙只在维护者的 Mac 钥匙串里，签读法包。两把公钥写在 `keys.json`，也内置在读伴里。自动钥匙就算泄露，也伪造不出“人工看过”的读法包。

---

## English (short)

This is the plugin market for **Duban (读伴)**, a Mac app for deep reading. It contains a signed index (`index.json` + Ed25519 signature `index.json.sig`), plugin files, and a daily robot that finds and checks plugins.

Plugins are data only (no code): **skins** (14 colors, contrast-checked), **libraries** (a public-domain OPDS catalog URL plus the domains it uses), and **reading styles** (a short prompt; these must be reviewed and signed by a human).

To submit: put a `duban-plugin.json` (≤ 64 KB, format above) at the root of a public GitHub repo with an allowed license, and add the topic `duban-plugin`. Bump `version` whenever the content changes.

We do **not** accept pirate sources, shadow libraries, or anything involving DRM removal. To report a problem, open an issue with the plugin id.
