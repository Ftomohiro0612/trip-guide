# メモリップ おでかけ候補(Android)

写真を1枚ずつ選ばなくても、端末の写真から「○月○日(日)、○○動物園に行きましたか？」という
おでかけ候補を出し、確認した分だけメモリップの訪問履歴に残す Android アプリ。

Web 版の「写真からおでかけ記録を作る」(`app/mypage/visits/from-photo`)と同じ考え方
(撮影日 + EXIF の位置 → 近い施設)を、写真選びから自動にしたもの。

## 何をするか

1. 初回に写真へのアクセスを許可してもらう(`READ_MEDIA_IMAGES` + `ACCESS_MEDIA_LOCATION`)。
2. 直近 90 日の写真の撮影日時と位置を **端末内で** 読み、同じ日・同じ場所(半径 2km)の写真を
   ひとつのおでかけにまとめる(3 枚以上)。
3. おでかけの位置を、同梱の施設一覧(`data/facilities_data.json` から生成)と照合する。
   - いちばん近い施設が明らかなとき(700m 以内で、2 番目と十分に差がある)だけ
     「○○に行きましたか？」と聞く。
   - 近くに複数あって決められないとき・近くに施設がないときは断定せず、行き先を選んでもらう。
   - 自宅など、何日も写真がある場所は候補にしない。
4. 親は「記録する」「場所を直す」「見送る」を選ぶ。
   - 記録する: 既存の `visits` に 1 行、代表写真(最大 2 枚、再エンコードで EXIF/GPS を除去)を
     既存の `visit-photos` / `visit_photos` に保存する。Web 版と同じテーブル・同じ RLS。
   - 記録・見送りの結果は端末に保存し、同じおでかけは二度と出さない。
   - 同じ日・同じ施設の記録が Web 側にすでにあれば、新しい記録は作らない。

## 外に出るデータ

- 「記録する」を押す前: なし(写真・位置・候補はすべて端末内)。
- 「記録する」を押した後: 行き先・日付・代表写真(GPS 除去済み)だけを、メモリップと同じ Supabase へ。
  撮影場所の座標は、行き先を手入力した場合も含めて送らない。
- 顔認識なし。解析・ログ送信なし。

## ビルド

必要なもの: JDK 17、Android SDK(platform 35 / build-tools 35)、Node.js。

1. `memorips.properties.example` を `memorips.properties` にコピーし、Web と同じ公開値
   (`NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY`)を入れる。このファイルは git 管理外。
2. `local.properties` に `sdk.dir=<Android SDK の場所>` を書く(git 管理外)。
3. `./gradlew testDebugUnitTest assembleDebug`
4. APK: `app/build/outputs/apk/debug/app-debug.apk`

施設一覧(`app/src/main/assets/facilities.json`)はビルド時に
`scripts/build-facilities-asset.mjs` が生成する(git 管理外)。施設データを更新したらビルドし直す。

## ログイン

- メールアドレス + パスワード: そのまま使える。
- Google: ブラウザで認証して `memorips://auth-callback` に戻る(Supabase PKCE)。
  Supabase の Auth → URL Configuration → Redirect URLs に `memorips://auth-callback` の登録が必要。

## 対象外

ストア公開、子どもの顔認識、バックグラウンドでの常時スキャン(アプリを開いたときに読む)。
