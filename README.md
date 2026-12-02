# AutoSpine

AutoSpine 用來製作 Spine 角色的骨架與動畫。提供已拆圖、擺好位置的 Spine 專案和動作需求，透過 Claude 或 Codex 操作，產出可繼續編輯的 Spine 專案與檢查影片。

[安裝指南](docs/INSTALL.html) · [使用說明](docs/USER_GUIDE.md) · [盲測報告與影片](docs/reports/blind-tests/README.md) · [動畫知識庫](knowledge/animation/index.html)

## 開始使用

1. 安裝 AutoSpine 外掛。電腦需有 Node.js 22.12 以上；輸出 Spine 專案與影片另需 Spine 4.0.64 和 ffmpeg（也可交付成 3.8、4.1、4.2 專案）。
2. 準備角色的 `.spine` 檔及圖片資料夾。
3. 在 Claude Code、Cowork 或 Codex 說明要做的動作，例如：

   ```text
   用 autospine 把 D:\素材\角色\角色.spine 的 idle 做成 2 秒循環呼吸，手扶著額頭不動，輸出到 D:\輸出\角色
   ```

看完檢查影片，直接說要修改哪裡，例如「頭部擺動小一點」或「拐杖跟著手動」。

## 交付內容

| 檔案                      | 用途                                                      |
| ------------------------- | --------------------------------------------------------- |
| `<名稱>.spine`            | 在 Spine 4.0.64（或指定的 3.8、4.1、4.2）開啟，可繼續修改 |
| `<名稱>.mp4`              | 檢查網格、骨架與動畫；有人工版時並排比對                  |
| `<名稱>-vs-reference.mp4` | 有參考影片時：參考、AutoSpine、差異三欄並排比對           |
| `images/`                 | 專案使用的圖片，交付時需一起保留                          |
| `_work/`                  | 方案、建置與比對紀錄，之後重做時使用                      |

處理時使用原檔的副本。沒有安裝 Spine 時，會提供 JSON，需用 Spine 的 Import Data 匯入。

## 交給遊戲程式與交付檢查

要直接進 Cocos 或 Unity 的檔案，交付時說明目標環境與類型（`--target=cocos`、`unity`、`unity-4.1`，`--kind=character`、`symbol-high`、`bigwin` 等）。AutoSpine 會：

- 用該環境的 Spine 版本交付（Cocos 3.8.99、Unity 4.0.56、Unity 4.1.24）；
- 在 root 下加一根 `Actor` 骨，畫面不變；
- 依[交付規範](skills/autospine/references/delivery-conventions.md)檢查版本、命名、root 與 `Actor`、混合模式與 `_Add`、Point、遮罩數與點數、權重、語系文字與數字、骨頭數、三角面與 Draw call 上限、動畫第 0 幀、循環頭尾、報獎與 Loading 動畫命名，結果附在交付報告；有問題只列出，不擋交付。

美術自己做的 `.spine` 或 JSON 也能單獨檢查（`check-delivery`）：除了骨架，也會檢查項目資料夾（`.psd`、`Images/`、`Previews/`、`Export/`、沒用到的圖、Symbol 偶數尺寸、Loading 與大廳 Icon 的檔名和尺寸），以及 `Export/` 裡的 `.skel`、`.atlas` 與合圖頁。三角面只算 Setup 姿勢，動畫高峰面數、遮罩內面數與實際 Draw call 仍需看 Spine 的 Metrics。詳見[使用說明](docs/USER_GUIDE.md#交給遊戲程式cocosunity)。幾個骨架要一組一份圖集時，用 `export-grouped` 依分組設定檔匯出：沒用到卻勾匯出的附件會先擋下，匯出後檢查缺圖與跨組的圖（ADR-058）。

## 使用前請注意

- 圖片部件需先拆好、擺好位置。
- 請說明動畫長度、是否循環，以及手和道具的狀態。單次動作建議附上標明幀數的關鍵姿勢圖。
- 有參考影片時一併提供（單色背景、從第 0 幀開始）。做完會和影片比對動作並回報結果，沒通過時由你決定是否修改。
- 目前不會依參考圖片自動產生表情或網格變形。完成後仍需看影片確認動作、接縫與變形。

## 開發與技術文件

[方案格式與手動指令](docs/CHARACTER_PLAN.md) · [MCP 工具](docs/MCP_ADAPTER.md) · [程式架構](ARCHITECTURE.md) · [開發紀錄](AUTOSPINE_DEVELOPMENT_WORKFLOW.md)

原始碼保留外掛、報告數據與縮圖，測試影片改為[按需還原](docs/reports/blind-tests/README.md#歷史影片)。下載最新 ZIP 不含歷史影片；第一次使用 Git 下載時，可只取得最新版，避免一併下載舊影片歷史：

```text
git clone --depth 1 https://github.com/Wayne188-yiching/AutoSpine.git
```

開發環境需有 Node.js 22.12 以上及 npm 12：

```text
npm install
npm run build
npm run verify
```

引擎或內附文件修改後，執行 `npm run build:plugin` 更新外掛，發布時同步提高外掛版本。

## 授權

本專案為私人專案，未開放授權。Spine 編輯器與 Runtime 依 Esoteric Software 的授權條款使用。
