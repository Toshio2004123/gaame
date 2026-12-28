# かんりくん　Claude 版

Claude のページとして開く版です。空の状態から始まり、業務、添付、コメントを Claude 側の保存先に残します。画面と業務規則は [Teams 版](../teams/README.md) の `src/component/` を共用し、保存先と登録フォームだけをここに置いています。

## Teams 版との違い

- データは会社の Microsoft 365 ではなく、Claude のページに付くデータベースと添付保管庫に保存します。
- 利用者には Claude のアカウントと、ページの共有設定で「投稿者（Contributor）」以上の権限が必要です。
- 使える人は全員が全業務を見られます。業務ごとの非公開はありません。
- 担当者・確認者の操作制限は画面上の制御です。保存先では強制しないため、正式な決裁には使えません。
- 添付は画像、PDF、動画、CSV、テキストです。Office ファイルは添付できません。
- 変更履歴、復元、Teams への個人通知はありません。業務の削除は元に戻せません。

## ファイルで配る版（`dist/かんりくん.html`）

1つのHTMLファイルです。アカウントもサーバーも使わず、PCの Chrome や Edge などで開けます。業務と添付は開いた人のブラウザの中（IndexedDB）だけに保存し、外部とは通信しません。

- 開いた人どうしでデータは共有されません。渡すときは「データを書き出す」で作ったファイルを、相手が「データを読み込む」で開きます。読み込むと、相手の今の業務はすべて置き換わります。
- ログインはありません。同じブラウザを使う人は全員のデータを見られ、「操作する人」を切り替えられます。
- ブラウザの閲覧データを消すと業務も消えます。定期的に書き出してください。

## 開発

```sh
(cd ../teams && npm ci)
node build.mjs
../teams/node_modules/.bin/tsc -p .
node test/browser.mjs
node test/local.mjs
```

`dist/index.html` は Claude のページとして公開する版、`dist/かんりくん.html` はファイルで配る版です。ブラウザ試験には Playwright が必要です。

ページには次の機能を宣言します。`read: "interact"` により、閲覧だけの人や組織外の閲覧者にはデータを出しません。

```json
{
  "db": { "rules": [
    { "path": "", "read": "interact", "write": "interact" },
    { "path": "members", "read": "interact", "write": "admin" },
    { "path": "members/{self}", "read": "interact", "write": "interact" }
  ] },
  "user": { "scopes": ["profile"] },
  "assets": { "upload": "interact" }
}
```
