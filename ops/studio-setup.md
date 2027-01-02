# スタジオ（/admin/studio）の準備

カットプレスのサイトから、Vast.ai の GPU サーバーのオン・オフと ComfyUI での画像・動画の生成を操作する。
入り口は `https://cutpress.net/admin/studio`（注文の管理と同じ合言葉）。

## 1. Vast.ai でサーバーを借りる

- テンプレート：**ComfyUI**（Vast.ai 公式）
- GPU：RTX 4090（24GB）から。足りなければ 48GB（RTX A6000 など）
- ディスク：250GB（画像＋動画のモデルで約170GB）
- 信頼性 98% 以上、Internet の $/TB が安いホスト
- インスタンスの**ラベルを `cutpress`** にする（サイトはこのラベルのものを操作する）
- 環境変数（Vast の Account → Environment Variables か、テンプレートに）
  - `HF_TOKEN` … Hugging Face のトークン（LTX-2.5・FLUX Klein の一部は規約への同意が必要）
  - `CF_TUNNEL_TOKEN` … 下の 2 で作るトンネルのトークン

## 2. Cloudflare で ComfyUI に固定URLを付ける

1. Cloudflare Zero Trust → Networks → Tunnels → トンネルを作る（名前は `cutpress-comfy` など）
2. トークンをコピーして、Vast の `CF_TUNNEL_TOKEN` に入れる
3. Public hostname を追加：`comfy.cutpress.net` → Service `http://localhost:<ComfyUI の内部ポート>`
   （内部ポートはインスタンスの `PORTAL_CONFIG` か Instance Portal の Tunnels 画面で確認する。
   外部と内部のポートが違うときは内部のほうを指定する）
4. Zero Trust → Access → Applications で `comfy.cutpress.net` を守る
   - ポリシー1：自分のメールアドレスだけ許可（ブラウザから直接 ComfyUI を開く用）
   - ポリシー2：**Service Auth** でサービストークンを許可（サイトのプログラムが使う）
   - Access → Service credentials でサービストークンを作り、Client ID と Client Secret を控える

## 3. サイトの「変数とシークレット」に登録する

Cloudflare → Workers & Pages → cutpress-site → 設定 → 変数とシークレット（種類は「シークレット」）

| 名前 | 中身 |
|---|---|
| `VAST_API_KEY` | Vast.ai → Account → API Keys で作ったキー |
| `COMFY_URL` | `https://comfy.cutpress.net` |
| `CF_ACCESS_CLIENT_ID` | サービストークンの Client ID |
| `CF_ACCESS_CLIENT_SECRET` | サービストークンの Client Secret |
| `STUDIO_IDLE_MIN`（任意） | 何分使わなければ自動停止するか。省略時 30 |
| `VAST_INSTANCE_ID`（任意） | ラベルで選ばず番号で固定したいときだけ |

`https://cutpress.net/api/health` で `VAST_API_KEY` と `COMFY_URL` が `true` になれば登録できている。

## 4. モデルとノードを入れる（初回だけ）

サーバーのターミナル（Instance Portal の Jupyter か SSH）で Claude Code を起動し、次を頼む：

```
https://github.com/mojomast/open-higgsfield-skills を ~/.claude/skills に入れて。
COMFY_URL=http://127.0.0.1:<ComfyUI の内部ポート>。
skills/google-colab-runner/references の custom-nodes.lock.json と models.json を使って、
flux3-klein-stills と ltx25-image-to-video の flux2_klein_t2i_lean / ltx25_t2v に必要な
カスタムノードとモデルだけをComfyUIに入れて（gatedはHF_TOKENで）。
ComfyUIを再起動して comfyui-preflight で足りないものがゼロになるまで直して。
```

## 使い方と注意

- 「起動」→ ComfyUI が「接続OK」になったら生成できる。できた画像・動画はサイト側（KV）に保存されるので、サーバーを止めても残る（24MB を超えるものは非公開の R2 に入る。1ファイル500MBまで）
- **自動停止**：10分ごとに確認し、決めた時間なにも生成していなければ止める（くわしくは下の「安全装置」）。サーバーで Claude Code を長く使うときは画面のチェックを外す
- 停止したサーバーは、GPU を他の人に取られると「GPUの空き待ち」のまま再開できないことがある。そのときは Vast で同じ条件のインスタンスを借り直し、ラベルを `cutpress` にして 4 をやり直す
- 停止中もディスク代はかかる。しばらく使わないなら Vast で Destroy する
- 動画のひな形（LTX-2.5）のライセンスは OSI 承認のオープンソースではない。商用で使う前にモデルの条件を確認する
- 「自分のワークフローを追加する」から、ComfyUI で書き出した API 形式の JSON（`{{PROMPT}}`・`{{SEED}}` 入り）を足せる

## スタジオ v2（参照・GPT Image・SD/LoRA・モデル管理）

- GPT Image を使うには、Cloudflare の「変数とシークレット」に `OPENAI_API_KEY`（シークレット）を追加する。
- サイトからモデルや LoRA を入れるには、Vast のターミナルで次を1回実行する（借り直したときも同じ）：

  ```
  curl -fsSL https://raw.githubusercontent.com/imonbin/cutpress-site/main/ops/comfy/provision.sh | bash
  ```

  HF_TOKEN / CIVITAI_TOKEN / CF_TUNNEL_TOKEN を聞かれたら貼る（画面には出ない。/workspace/.cutpress_env に保存）。
- 自作ワークフローの目印：`{{PROMPT}}` `{{SEED}}` `{{NEGATIVE}}` `{{IMAGE1}}`〜 `{{VIDEO1}}`〜 `{{WIDTH}}` `{{HEIGHT}}` `{{FRAMES}}`

## 安全装置（止め忘れ・取りこぼしを防ぐ）

**借りているサーバーでも、最初の1回はセットアップをやり直す**（見張り番とアップデート機能が入る）。新しく借りたサーバーには自動で入る。

| 仕組み | 動き |
|---|---|
| 自動停止 | 使わないまま 30分（`STUDIO_IDLE_MIN`）で停止。生成中・モデルのダウンロード中・アップデート中は待つ |
| 連続稼働の上限 | 既定 6時間。自動停止をオフにしても効く。生成中なら最大1時間だけ待つ。「まだ使う」で数え直し |
| 止まったかの確認 | 停止を頼んでも動いていたら10分ごとに頼み直し、2回だめならメール（`CONTACT_TO` あて） |
| 切り替え前のサーバー | ラベル `cutpress` のものは、使わないまま30分で停止。ラベルの無いものは止めずに画面で知らせる |
| 見張り番（サーバー側） | サイトからの確認が3時間とだえたら、サーバーが自分で停止する。サイトや Vast の API キーに問題が起きたときの保険 |
| 緊急停止 | `https://cutpress.net/admin/studio/stop`。JavaScript なしで動く。iPhone のホーム画面に置ける |
| 生成物の保存 | 画面を閉じていても10分ごとに回収。手動で止めるとき・削除するときも先に回収する |

- 見張り番の時間は、サーバーの `/workspace/.cutpress_env` に `CUTPRESS_WATCHDOG_HOURS=5` のように書くと変わる（0 でオフ）。**サイトを通さずに長時間使うときは延ばしておく**
- 見張り番の記録：`/workspace/cutpress_watchdog.log`（`instance key MISSING` と出ていたら働いていない）
- 停止しても**ディスク代はかかり続ける**。使い終わったら「削除」

## ComfyUI のアップデート

「モデル」タブの「アップデートする」で、公式の最新安定版（`vX.Y.Z` のタグ）になる。

- GPU 用の PyTorch は入れ替えない（今の版に固定して、ほかの部品だけ入れる）
- 再起動して、版の番号と応答を確かめる。だめなら自動で元の版に戻す
- 更新で使えなくなったノードがあれば名前を表示する。「前の版に戻す」で戻せる
- 記録：`/workspace/cutpress_update.log`。ComfyUI 本体のファイルを手で変えているときは、何もせずに中止する

## 動画モデルの使い分けとライセンス

| ひな形 | 元 | メモ |
|---|---|---|
| MiniMax H3（自分のGPU） | ComfyUI 公式テンプレートと同じつなぎ方 | 4〜15秒・音付き。モデルは約21GB＋文章の読み取り用15GB（順番に載せ替えて動く）。GPU ごとの速さは未計測 |
| MiniMax H3（人物・動きを参照） | 同上 | 画像9枚・動画1本まで |
| SeedVR2（動画を2倍に） | 同上 | 元の動画が大きいほど時間とメモリを使う |
| Hailuo H3（有料） | MiniMax の API | GPU 不要。秒数ぶんの API 料金 |

**MiniMax H3 を商用で使う前に**、必ず [ライセンス原文](https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE) と [ComfyUI の案内](https://docs.comfy.org/tutorials/video/minimax/minimax-h3) を確認する。
自分の GPU で作ったものの商用利用は条件付きで、米国・EU・英国・韓国は許諾の対象外とされている（借りる GPU の場所にも注意）。
