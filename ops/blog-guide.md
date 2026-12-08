# ブログ記事の書き方（content/journal/*.md）

1記事 = 1ファイル。ファイル名は `YYYY-MM-DD-英小文字の名前.md`。

## 先頭（必須）
```
---
title: 記事タイトル
date: 2026-12-07
category: Tシャツ / 音楽 / アート / ゲーム / プリント / AI / ウェア のどれか
image: 一覧と記事の上に出る写真（assets/img のファイル名、または https:// の画像URL）
summary: 一覧に出る一文（40字以内）
pr: true   ← 広告を含むとき（[[affiliate]] や [[ad]] を使うと自動で true になる）
---
```

## 本文で使えるもの
| 書き方 | 表示 |
|---|---|
| `## 見出し` / `### 小見出し` | 見出し |
| `- 項目` | 箇条書き |
| `**太字**` | 太字 |
| `[文字](https://…)` | リンク（外部は新しいタブ） |
| `![説明](art-001.jpg)` | 写真＋説明文。ファイル名だけなら assets/img の中。https:// の画像も可 |
| `> 文` | 引用 |
| `---` | 区切り線 |
| `[[youtube:動画URLかID｜説明]]` | YouTube を埋め込み（区切りは半角の \|） |
| `[[game:スラッグ]]` | サイトのゲームを紹介カードで表示（data/games.json の slug） |
| `[[gallery:6]]` | 最新の AIアートを6枚並べる |
| `[[affiliate:商品名\|リンクURL\|ひとこと\|画像]]` | アフィリエイトの紹介枠（PR 表示つき、rel="sponsored"） |
| `[[ad]]` 〜 `[[/ad]]` | A8.net・もしも・Amazon などの広告コード（HTML）をそのまま貼る |

広告を含む記事には、一覧と記事に「PR」、本文の最初に「この記事には広告が含まれます」が自動で出ます（ステマ規制への対応）。

## ゲームを追加する
1. `games/<スラッグ>/index.html` にゲームの HTML を置く（1ファイルで動くもの）。サムネイルは `games/<スラッグ>/thumb.jpg`。
2. `data/games.json` に `{"slug", "title", "genre", "summary", "date", "thumb", "about"}` を足す。
3. `games/<スラッグ>.html` に遊ぶページが自動ででき、games.html の一覧に並ぶ。
