# WebView2 SDK

[Microsoft.Web.WebView2 1.0.4402.50](https://www.nuget.org/packages/Microsoft.Web.WebView2/1.0.4402.50) の次のファイルを Asanize と共通で使用しています。

- `lib/net462/Microsoft.Web.WebView2.Core.dll`
- `lib/net462/Microsoft.Web.WebView2.WinForms.dll`
- `runtimes/win-x64/native/WebView2Loader.dll`

ビルド時にランチャーへ埋め込みます。実行時は端末の WebView2 Runtime を利用し、ネイティブローダーのみをローカルのアプリデータに配置します。SDK 更新時は HostWindow.cs のローダー格納先の版番号と [LICENSE](../../licenses/WebView2-LICENSE.txt)、[NOTICE](../../licenses/WebView2-NOTICE.txt) を合わせて更新してください。
