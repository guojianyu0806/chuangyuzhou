# 创宇宙国赛 v5 源码说明

本分支用于 2026 年国赛提交准备，源码基线来自国赛工程 `codex/national-v1` 的提交 `57146a2`。

## 运行

需要 Node.js 22.13 或更高版本。基础网页应用不需要安装 npm 依赖或下载模型。

```bash
node yuzhou/start.mjs
```

浏览器访问 `http://127.0.0.1:4397/`。首次启动会在 `yuzhou/.cu-runtime/data/` 生成本地初始化口令。评审时请使用独立的数据目录，避免覆盖已有资料。

## 当前演示范围

本分支对应的真实能力包括个人工作台、空间与自由画布、主题列表、三维主题星图、AI 归类审核与确认、宇宙负荷气象站、改期执行与撤销、预算小程序、沙箱 X 光红队探针、梦境流动、灵感对撞和 DDL 提示设置。

AI 归类与灵感对撞保留人工审核边界。基础演示使用本地可控夹具，不能把本地演示回复表述为云端模型稳定性结论。真实模型连接需要用户在本地配置环境变量或设置页输入自己的密钥，密钥不随仓库提供。

## 运行边界

比赛工程默认只绑定本机 `127.0.0.1`，用于隔离评审数据。公网部署需要单独配置发布目标、访问控制和评审账号，不能把本地地址当作公网在线演示地址。

## 版本与验证

- 源码分支：`codex/national-v1`
- 关键源码提交：`57146a2`
- 修复提交：`eb44dfe`
- 当前复核：Node 语法检查覆盖 157 个 `.mjs` 文件，针对 v5 新增前端模型与布局测试 115 项全部通过。完整后端测试直接从临时目录启动时会触发工程的 `competition_path_outside_copy` 隔离保护，因此没有把该次全量运行写成通过结论
- 参赛视频以 `media/national-v5/chuangyuzhou-national-v5-final.mp4` 保存为公开媒体文件。公开材料包 `media/national-v5/chuangyuzhou-national-v5-submission-public.zip` 包含演示视频、无旁白素材、音频、字幕和文档，源码以本分支形式提供
- 作品介绍文档以 `media/national-v5/chuangyuzhou-national-v5-work-introduction.pdf` 保存为公开 PDF

- 修订版公开材料包 media/national-v5/chuangyuzhou-national-v5-submission-public-v4.zip 同样公开可读，包含修正后的分镜时间码和最新外部核验记录，旧公开版保留。
