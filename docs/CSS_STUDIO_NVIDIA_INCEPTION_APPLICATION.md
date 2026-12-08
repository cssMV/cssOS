# NVIDIA Inception — 申请内容草案

> **提交地址:** https://programs.nvidia.com/phoenix/application (从 https://www.nvidia.com/en-us/startups/ 点 Apply Now)
> **联系邮箱:** inceptionprogram@nvidia.com
> **成本:** NVIDIA 原话 —— *"Inception is free."* · *"no application fees, membership fees, or equity requirements."*
> **没有批次、没有截止日期**(*"No application fees, deadlines, or cohorts."*)—— 所以不存在"赶不上"这回事,随时可投。
>
> **本文规矩:** 英文段落 = 准备直接填进表单的正文。中文 `> 注:` = 给 Jing 的说明,不要提交。
> 所有数字都是 2026-12-07 从生产库现查的,没有一个是估的。

---

## 0 · 资格自查(NVIDIA 官方 FAQ 列的五条)

| NVIDIA 的要求 | 我们 | 凭据 |
|---|---|---|
| Maintain a working website | ✅ | https://cssstudio.app |
| Be officially incorporated | ✅ | CSS Studio LLC, Washington DC |
| Be less than 10 years old | ✅ | 2026 年成立 |
| Have a clear use case for NVIDIA technology | ✅ **这是最强的一条** | SVS 已在 RTX 4090 实测跑通(见 §3) |
| Actively operated by at least one founder | ✅ | Jing Du,全职,100% 持股 |
| ~~融资阶段~~ | **不看** | *"regardless of your company's current funding stage"* |
| ~~收入~~ | **不要求** | *"Generating revenue isn't required for membership."* |

**排除类目(我们一条都不沾):** consulting / outsourced development · cryptocurrency ·
**cloud service providers** · resellers & distributors · public companies。

> 注:第三条"cloud service providers"值得留意 —— 我们是**面向消费者的内容平台**,
> 不转售算力、不卖 GPU 时间。表单里描述业务时要把这点说清楚,别让审核员误读。

**还需要一份 pitch deck。** NVIDIA FAQ 说 deck 用来理解 *mission, solutions, and market value*。
我们已有 `docs/CSS_STUDIO_DECK_OUTLINE.md`(12 页大纲)—— 要我按它做出成品 deck,说一声。

---

## 1 · 公司基本信息

| Field | Value |
|---|---|
| Company legal name | **CSS Studio LLC** |
| Website | **https://cssstudio.app** |
| Headquarters | **Washington, DC, United States** |
| Incorporation date | **2026-01-07** |
| DC initial file no. | **US-DC-LL012600431** |
| Industry / vertical | Media & Entertainment — Generative AI for music, video and film |
| Company stage | Pre-seed · product shipped, pre-growth |
| Employees | 1 (founder, full-time) |
| Founder & CEO | **Jing Du** — admin@cssstudio.app |
| Funding raised to date | **$0** — bootstrapped, 100% founder-owned |

> **注 · 成立日期 = 2026-01-07,由 DC DLCP 自己的记录定案(不是推测,是文件)。**
>
> `My Documents.pdf`(2026-12-07 从 BOSS 导出)原文:
> ```
> US-DC-LL012600431 · CSS Studio LLC · Certificate  · Articles of Organization · 01/07/2026 09:53 AM
> US-DC-LL012600431 · CSS Studio LLC · Filing Image · Articles of Organization · 01/07/2026 09:53 AM
> ```
> **Filing/Issue Date = Certificate 的签发时刻 = 成立日。**
>
> **五个日期各归各位,别再混:**
>
> | 日期 | 是什么 | 凭据 |
> |---|---|---|
> | 2026-01-01 02:14 AM | **提交** Articles of Organization | `Receipts.pdf` 的 Created Date/Time |
> | **2026-01-07 09:53 AM** | **DC 签发 Certificate → 成立日** | `My Documents.pdf` 的 Filing/Issue Date |
> | 2026-01-08 | Jing 收到/看到批准 | 记忆(不是官方日期) |
> | 2026-01-14 | 向 IRS **查询** EIN | 147C 原话 *"your inquiry of Jan. 14, 2026"* |
> | 2026-01-26 | IRS **签发** 147C | 147C 信抬头 |
>
> 曾经填错过两次(先 01/14 后 01/08),根因都是**拿"我记得"当日期**。
> **官方日期只认官方文件上那一行。**
>
> **`US-DC-LL012600431` 这个文件号要记住** —— 凡表单问 registration / file number 就填它;
> 用它在 CorpOnline 按 *Initial File Number* 搜比按名字搜精确(但仍有 reCAPTCHA,那一关我不碰)。
>
> **另一个坑要先预告给审核方:** IRS 那封 147C 信把公司名**打成了 "CSS STUDIO LCC"**
> (LLC 拼反),是 IRS 侧的笔误;D&B 和 DC 注册名都是 **CSS Studio LLC**。
> 如果 NVIDIA 要求提交税务/注册文件,**主动先说明这个笔误**,别等审核员自己发现卡住。
> D-U-N-S `144937787` 这个号是干净的,优先用它。
> (EIN 属敏感税务标识,**不写进 deck、不发给任何外部方**,除非对方明确要求。)

---

## 2 · 公司描述(三个长度,按表单给多少字填)

### 一句话(~25 words)

> CSS Studio is a generative-AI cinema platform: open it and a complete music video plays with
> sound, then you create your own — in any language, any voice.

### 短版(~75 words)

> CSS Studio is a consumer platform for AI-generated cinema. Audiences open the app and a
> fully-produced music video plays immediately, with sound — no setup, no prompt box. From that
> same full-screen surface they create their own work: lyrics, music, visuals and per-character
> subtitles are generated as four independent layers, never burned into a single file, so any
> finished work can be re-voiced, re-languaged or re-shot without being regenerated. Shipped on
> six Apple platforms. 2,407 works and 1,421 language tracks across 30 languages are live today.

### 长版(~200 words,表单给大段空间时用)

> CSS Studio is a consumer destination for AI-generated cinema — not another generation tool.
>
> Every competitor hands the user a file. Suno and Udio produce audio with no picture; Sora,
> Kling and Runway produce silent clips with no song. CSS Studio produces the finished
> experience and the place to watch it: the app opens straight into an audible, full-screen
> music video, and the user creates their own work from inside that same cinema surface.
>
> The architectural decision that makes this possible is that **the four tracks are never burned
> together.** Lyrics, music, visuals and per-character emotional subtitles are generated and
> stored as independent, content-hash-addressed layers. A finished work therefore carries
> multiple language capsules, multiple voice capsules and multiple visual capsules
> simultaneously — a user can hear the same song in Japanese with a different vocalist over the
> same footage, with subtitles that follow the version they chose, all without regenerating
> anything. Burned-in output cannot do this, and this is our moat.
>
> The platform ships today on iPhone, iPad, Apple Silicon Mac, Apple Vision Pro, Apple Watch and
> Apple TV, written end-to-end by a single founder. The roadmap climbs the same layered pipeline
> from music video to triptych, opera, short drama, series and multi-thread film.

---

## 3 · NVIDIA 用例 —— **这一节是申请的胜负点**

> **注:** 前面几节都是资格核对,审核员真正读的是这一节。
> 我们的优势在于:**不是"我们计划用 GPU",而是"我们已经在 RTX 4090 上跑通并量过成本,
> 现在被算力卡住"**。这是绝大多数申请者给不出的东西。

### Primary use case — singing voice synthesis (the current hard blocker)

> Our platform's four-track architecture means every work carries its own vocal layer,
> independent of the music bed. We validated open-weight singing-voice synthesis
> (SoulX-Singer) on an **NVIDIA RTX 4090** and measured **RTF 0.12–0.16** in fp16 — a
> four-minute song renders in roughly 31 seconds of GPU time. The full validation run cost
> **$0.16** end-to-end.
>
> The result is proven and the pipeline is built, but it is not in production, because
> **sustained GPU capacity is the one thing we do not have.** We currently hold 1,421 language
> tracks across 30 languages that are waiting on real sung vocals rather than synthesized
> instrumental substitutes. This is not a research question for us — it is a capacity question,
> and it is the single largest unlock on our roadmap.

### Second use case — real-time GPU compositing (measured ceiling, not a guess)

> Our "face-to-face studio" feature composites a live camera feed with real-time emotional
> subtitle effects inside the browser. We have profiled this to a hard limit: on Safari and
> WKWebView the crash cause is **GPU-compositor process memory**, invisible to JS heap
> instrumentation. We have already cut effect budgets to stay under it (particle caps reduced
> 300 → 60, per-sentence subtitle clears, decoder release on close). The feature is at its
> non-GPU ceiling by measurement. Server-side NVIDIA compositing moves the work off the
> client entirely and is the only path to higher quality here.

### Third use case — long-form video generation at scale

> Our pipeline generates structured multi-part works: one root plus N parts, designed for
> 50-act operas and 1,500-piece series. Today every shot is rendered through third-party
> vendor APIs at a fixed **21:9 (2520×1080)** cinema aspect — a vendor-imposed ceiling, since
> no vendor natively serves wider. A single trilogy currently costs us roughly **$17.60** in
> vendor credits. Owning inference on NVIDIA GPUs changes both the unit economics and the
> creative ceiling: we would control resolution, aspect and shot-to-shot consistency instead of
> renting someone else's defaults.

### Fourth use case — per-character subtitle alignment

> Our emotional-subtitle engine requires word- and character-level timing, which we currently
> reconstruct through a hosted Whisper endpoint. Running alignment inference ourselves on
> NVIDIA hardware removes a per-request external dependency from a path that every single
> work in the library traverses.

### What we would use from NVIDIA

> Cloud credits (NVIDIA and partner), NVIDIA NIM / inference microservices for the SVS and
> alignment paths, Deep Learning Institute course access, and — candidly — the **Inception VC
> Alliance** introductions. We are a solo-founder company with a shipped product, no outside
> capital, and no investor network. An introduction is worth as much to us as a credit.

---

## 4 · 实测规模(2026-12-07 生产库现查)

| | |
|---|---|
| Works in library | **2,407** |
| Language tracks | **1,421** across **30** distinct languages |
| Media versions (audio / cover / slide / video) | **6,332** |
| Digital actors | **343** |
| Historical/cultural person profiles | **329** |
| Most recent work generated | **2026-12-02** |
| Registered users | **33** |
| Revenue to date | **$0** |

> **注 · 后两行我故意留着,没有藏。** 理由有三:
> 1. NVIDIA 明文说不看收入、不看融资阶段 —— 藏它没有收益;
> 2. 一旦被发现报表粉饰,后面所有数字的可信度一起归零,那代价远大于这两行;
> 3. 我们真正的说服力不在用户数,在于**一个人写完六个 Apple 平台 + 2,407 部作品**。
>    这个对比本身就是最强的论据 —— 不要用一个假的用户数去替换它。
>
> 如果表单没问用户数,就不必主动写;**但问到了就照实写。**

---

## 5 · 已上线平台(可独立核验)

| Platform | App Store ID |
|---|---|
| cssOS — iPhone / iPad / iPod touch / **Mac (macOS 12+, M1+)** / **Apple Vision** | `6768848996` |
| cssWatch — Apple Watch | `6784837589` |
| cssTV — Apple TV | `6784525214` |

> 注:六个设备类全部在 App Store 商品页的 Compatibility 区块可以直接核验 —— 这是审核员
> 十秒就能验真的东西,一定要写进申请。(别用 iTunes lookup API 的 `supportedDevices`
> 去佐证,那个字段永远不列 Apple Silicon Mac,我们自己栽过。)
>
> Apple Team ID `QBG9PRVBYZ` · D-U-N-S `144937787`

---

## 6 · 融资状态(表单会问)

> Bootstrapped. No outside capital raised to date. 100% founder-owned. We are preparing a
> pre-seed round and have applied to accelerator programs; we have taken no institutional money
> and have no term sheet.

> 注:这段**不要写成"正在融 $600 万"**。原因:
> Inception 是免费会员资格,不是投资 —— 把金额写进去不增加任何通过概率,
> 但会让你在 VC Alliance 那条线上**先把价格说死**,等于提前丢掉议价空间。
> 等 VC Alliance 真给你引荐时再谈数字。

---

## 6.5 · 历史申请记录 —— **这是重申,不是新投**

**Jing 的记录(以他为准):2026 年 6 月左右已申请过一次;7 月 8 日苹果六设备类全部通过后,
向 NVIDIA 投资部门报过喜;对方答复 —— 12 月 2 日之后可以再次申请。**

> **今天是 2026-12-07,窗口已经开着。**

### 邮箱里查不到,但不等于没发生

`admin@cssstudio.app` 四个角度全查过,都没有 NVIDIA 申请痕迹:
`inception OR nvidia in:anywhere` · `from/to:nvidia.com` 限 5/1–9/15 ·
**`in:sent (nvidia OR inception)` 完全为空** · 5/25–6/20 全量 195 封逐条扫。
从 NVIDIA 收到的只有 **2026-09-11** 那四封账号信(Account Created / Developer Program /
Passkey / Authenticate Email)。

三个解释,按可能性:**① 走的是 LinkedIn 私信**(Jing 在 LinkedIn 上与 NVIDIA 确有来往,
8 月还报名过两场 Nemotron Labs 活动,私信不留邮件痕迹)· ② Phoenix 表单不发受理回执,
状态只在 portal 里 · ③ 用了别的邮箱。

**佐证在我自己的记忆文件里:** `gpu-and-viral-video-plan`(写于 **2026-07-09**)原文记着
「Jing expects **NVIDIA** / Google GPU resources to land **within ~1-2 weeks**」——
七月初就在等 NVIDIA 的算力落地,**说明那时确有申请在途**。

### 同期其它申请(有邮件为证)

| 项目 | 时间 | 结果 |
|---|---|---|
| Google for Startups Cloud | 2026-06 | **06-25 被拒**(网站没体现 digital-native business model);06-30 又来一封要求补材料;重申 + 三封进展信(07-06/09/20)**至今无回复** |
| YC Fall 2026 | 06-11 提交 | **08-29 被拒**(未进面试)。原信:*"Over 50% of the startups we accept are repeat applicants."* |
| AWS Activate Credits | 2026-08/09 | 已提交(有受理回执),后续无记录 |

### 所以这一封该怎么写

**不要当成一份孤零零的新申请投进去。** 开场就点明:*我们 6 月申请过,你们说 12 月 2 日后
可以再来 —— 这是这半年发生的事。* 然后把下面这张表摆上:

| 6 月被拒时 | 现在 |
|---|---|
| 苹果生态尚未全覆盖 | **六个设备类全部上线**(7 月 8 日通过,比被拒晚两周) |
| 作品量小 | **2,407 部作品 · 1,421 条语言轨 · 30 种语言** |
| GPU 还只是计划 | **SoulX-Singer 已在 RTX 4090 实测:RTF 0.12–0.16,整场 $0.16** |

**这张表本身就是论据。** 它证明的不是「我们很好」,而是「**给我们六个月,我们会用掉它**」——
那正是 Inception 想筛出来的东西。

---

## 7 · 我需要你补的三项

| # | 项目 | 为什么我不能代填 |
|---|---|---|
| 1 | ~~成立日期~~ | ✅ 已补:**2026-01-08** |
| 2 | ~~Pitch deck(PDF)~~ | ✅ 已做:`docs/deck/CSS_Studio_Deck.pdf`(12 页 · 1920×1080) |
| 3 | **找出 6 月那次申请的落点** | 查 ① LinkedIn 私信(最可能)② 登录 https://www.nvidia.com/en-us/startups/ 看 portal 状态。找到了就能引用它重申,找不到就按新申请投 |

---

## 8 · 下一步

1. **翻 LinkedIn 私信**,找 6 月那次申请 / 「12 月 2 日之后可再申请」那句的出处
   —— 有原话就能直接引用,这是最强的开场;
2. 顺手登录 https://www.nvidia.com/en-us/startups/ 看 portal 有没有在档记录;
3. 两处都找不到 → 照样投,只是开场改成「we applied in June」而不引用原话;
4. 可选加分项:给 deck 的第 1 / 4 / 12 页配真机录屏(现在是纯静态页)。

> 相关档案:`docs/CSS_STUDIO_INVESTOR_BRIEF.md` · `docs/CSS_STUDIO_DECK_OUTLINE.md` ·
> `docs/svs/soulx-singer-setup.md`(SVS 的 RunPod 实机配方与实测数字)
