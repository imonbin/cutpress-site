# CUTPRESS サイト一式

高円寺のカッティング圧着オリジナルTシャツ工房「CUTPRESS カットプレス」のトップページと読みものです。

## すぐ公開したいとき

`dist/` フォルダの中身を、そのままサーバーに上げるだけで公開できます。
Cloudflare Pages なら「Direct Upload」で `dist` フォルダをドラッグ＆ドロップするだけです。

## 自動更新しながら運用するとき（おすすめ）

1. このフォルダを GitHub のリポジトリ `cutpress-site` にする。
2. Cloudflare Pages でそのリポジトリをつなぎ、次のように設定する。
   - ビルドコマンド：`python3 build.py`
   - 出力ディレクトリ：`dist`
3. 独自ドメインを Cloudflare Pages の「カスタムドメイン」に追加する。

以後は GitHub の中身が変わるたびに、Cloudflare が自動で組み立て直して公開します。

## フォルダの中身

| 場所 | 中身 | 触ると変わるもの |
| --- | --- | --- |
| `template/index.html` | トップページのひな形 | トップの文章、写真、レイアウト |
| `template/layout.html` | ほかのページ共通の枠 | ヘッダー、メニュー、フッター |
| `content/pages/*.html` | 各ページの本文 | ウェア、色見本、合成スタジオ、ガイドなど |
| `data/wear.json` | Printstarのウェア一覧 | ウェア一覧とウェア詳細ページ |
| `assets/site.css` `assets/site.js` | 共通の見た目と動き | 合成スタジオ、色見本、試算、相談文 |
| `data/events.json` | 音楽イベントの日程 | 「近日の予定」（終わった公演は自動で隠れる） |
| `content/journal/*.md` | 読みもの（1記事1ファイル） | トップの最新3件、記事ページ、一覧ページ |
| `assets/img/` | 写真 | 各ページの写真 |
| `build.py` | 組み立てスクリプト | `dist/` を作り直す |
| `dist/` | 公開用のでき上がり | ここをサーバーに上げる |
| `ops/` | 自動更新の指示文 | スケジュール実行の内容 |
| `src/worker.js` | サイトの入り口 | お問い合わせフォームの送信（メールで届く） |
| `wrangler.jsonc` | Cloudflare の設定 | 公開フォルダ、メール送信の設定 |

## 記事を手で足すとき

`content/journal/` に `YYYY-MM-DD-名前.md` を作り、先頭に `title` `date` `category` `image` `summary` を書きます（既存の記事が見本です）。
`draft: true` を入れると公開されません。
`url:` を書くと、記事ページを作らずにそのURLへリンクします（旧サイトの記事用）。

## 手元で確認するとき

```
python3 build.py
```

`dist/index.html` をブラウザで開くと、公開後と同じ見た目を確認できます。

## 注意

- 写真の一部はAIで作ったイメージです（フッターに明記）。

## お問い合わせフォーム

相談ページの送信は `src/worker.js` がメールにして届けます。届け先のアドレスはコードには書かず、Cloudflare の `cutpress-site` →「設定」→「変数とシークレット」に `CONTACT_TO`（シークレット）として登録します。届け先は Cloudflare の Email Routing で確認済みのアドレスである必要があります。
