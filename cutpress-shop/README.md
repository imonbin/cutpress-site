# 音楽ショップ（cutpress.net/shop）

Shyko-ne の8作品80曲。1曲50円。サイト本体（`src/worker.js`）が `/shop` と `/shop/*` をここの `worker.mjs` に渡す。

- 公開されるのは `static/` の試聴MP3、ジャケット、曲目、`page.html` だけ。**FLAC や鍵をこのリポジトリに入れない**（公開リポジトリ）
- `wrangler.jsonc` の `SALES` が `off` の間は試聴だけ

## 販売を始める手順

1. Cloudflare で R2 を有効にし、非公開バケット `cutpress-private-audio` を作る（r2.dev と公開ドメインは無効のまま）
2. FLAC 80曲を `cutpress-private-audio/masters/<SKU>.flac`（バケット名と同じフォルダの中）、Ritual Protocol の20曲は `05_Ritual_Protocol_20_FLAC/<SKU>.flac` に入れる。手元で確認するときは `python3 upload.py "/path/to/01_Masters_FLAC_60"`、送るときは `--remote` を付ける
   MP3（320kbps）は `mp3/<SKU>.mp3` に入れる。両方そろった曲だけ購入できる
   購入を止める国は `worker.mjs` の `NO_SALE`（いまはEUとイギリス）。試聴と購入済みのダウンロードは国で止めない
   1曲まるごとの試聴用（96kbps）は `listen/<SKU>.mp3` に入れる。入れた曲にだけ再生ボタンが出る。このリポジトリには入れない
3. `orders/` だけに、4日で消すライフサイクルルールを付ける（曲のフォルダには付けない）
4. `wrangler.jsonc` に `"r2_buckets": [{ "binding": "VAULT", "bucket_name": "cutpress-private-audio" }]` を足す
5. テスト用の別 Worker、別バケット、Stripe のテスト鍵で購入・取消・返金・ダウンロードを確かめる
6. 商用利用権、特商法の表記、税、返金条件、Stripe の本番審査を確認する
7. 本番の `STRIPE_SECRET_KEY` を Cloudflare のシークレットに登録し、`SALES` を `on` にする

## 止め方と戻し方

- 販売だけ止める：`SALES` を `off` に戻す。購入済みの人はダウンロードを続けられる（R2 の設定と鍵は消さない）
- ショップごと戻す：追加したプルリクエストを Revert する

## 注文の決まり

- 支払い画面は1時間で切れる。ダウンロードは注文の作成から72時間。返金、異議申し立て、金額違いの注文は開けない
- 自動メールはない。困った購入者には、Stripe で支払いを確認してから手動で対応する

確認：`node test.mjs`（外部には通信しない模擬テスト）
