# 起動アニメーションと環境確認

## 実際に使うランチャーを確認する

通常の起動にはランチャーの `VBA2SRC.exe` を使います。開発用は `dist\launcher\VBA2SRC.exe`、手動共有用は `dist\release\VBA2SRC.exe` です。`dist\VBA2SRC.exe` は本体なので、直接開くと起動アニメーションを省略します。ショートカットのリンク先はフォルダ名まで確認してください。

リポジトリの `起動環境を確認.bat` を開くと、Windowsと.NET Frameworkの情報、ランチャーのバージョン、更新日時、ファイルサイズを表示します。別のフォルダにあるランチャーはPowerShellから指定できます。

```powershell
.\scripts\diagnose_console.ps1 -LauncherPath 'Z:\配布フォルダ\VBA2SRC.exe'
```

診断は対象ファイルを実行せず、Windowsのバージョン情報を読み取ります。管理者権限は不要です。設定は変更せず、ユーザー名や指定したフルパスも出力しません。

| 診断結果 | 確認すること |
| --- | --- |
| `Launcher build: 1.51.16` | ランチャーのビルド番号です。既存のランチャーはビルド時に上書きしないため、本体と番号が異なる場合があります。本体のバージョンは「設定 → 情報」で確認できます。 |
| `Launcher not found` | ファイルの場所と共有フォルダへの接続を確認し、実際に使っているEXEを指定してください。 |
| `Launcher build: unknown` | 本体など別のファイルを指定していないか確認してください。 |
| `Launcher inspection failed` | 対象ファイルの読み取り権限やPowerShellの制限を確認してください。 |

`-LauncherPath` を省略すると、現在のフォルダ、スクリプトのフォルダ、その親フォルダを起点に、それぞれの直下と `dist\launcher`、`dist\release` を探します。直下の同名ファイルは、ファイルの説明が `VBA2SRC Launcher` の場合だけ表示します。複数見つかった場合は `Launcher source` で区別できます。

## 起動とアニメーションを切り分ける

開発ビルドの例です。配布版の場合は、実際に使っているランチャーのパスに置き換えてください。

```powershell
.\dist\launcher\VBA2SRC.exe --preview
.\dist\launcher\VBA2SRC.exe --no-animation
```

- `--preview` は本体を起動せず、水面と書類のアニメーションだけを再生します。Escで閉じます。
- `--no-animation` は演出を省いて本体を起動します。通常起動の途中でEscを押した場合も、本体の起動は続きます。

描画にはWindows Formsのダブルバッファを使います。端末のフォントや文字コードを調整する必要はありません。
