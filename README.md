# DIVE 1.51.46

Development, Inspection & Versioning Environment

配布用の `DIVE.exe` から起動します。起動アニメーション中は、ロゴや背景を左ボタンでドラッグしてウィンドウを移動できます。メイン画面は移動した位置に表示されます。

右上の × で通知領域に格納し、左下または通知領域の「終了」でアプリを終了します。タスクバーに固定するときは、配布用の `DIVE.exe` を起動してからピン留めしてください。

## 1.51.46 への移行

Windows Forms と Microsoft Edge WebView2 に画面を移行しました。Windows 端末に .NET Framework 4.8 と WebView2 Runtime が必要です。

**初回は配布用ランチャーと版別の本体をセットで更新してください。** ビルドは既存のランチャーを上書きしません。DIVE を終了し、配布先の `DIVE.exe` と開発用の `dist/launcher/DIVE.exe` を退避してから、対象環境のリリース先を設定してビルドします。1.51.45 のピン留め対応は新ランチャーにも引き継いでいます。

設定の「外観と演出」でテーマ、文字サイズ、起動時のアニメーションを変更できます。SQL 接続先の変更は再起動後に反映されます。

画面資材は `dive_app/web`、Windows 固有の操作は `dive_app/launcher`、Python 側の処理受付は `dive_app/backend.py` です。版別の本体が画面資材を名前付きパイプで渡します。従来の Qt 画面のソースは移行時の参照用に残し、配布 EXE からは PySide6 と shiboken6 を除外しています。
