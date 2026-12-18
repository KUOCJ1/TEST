// 由 scripts/build-company-maturity-seed.py 從 docs/企業AI成熟度評測題庫_v1.xlsx 產生，請勿手改。
// 題庫文字以 Excel 為準；等級切點等可調設定的「預設值」在 settings，上線後以資料庫裡的設定為準。
export const COMPANY_MATURITY_SEED = {
  "items": {
    "full": [
      {
        "id": "A1",
        "version": "full",
        "dimension": "A",
        "text": "我能在一分鐘內講出公司今年想靠 AI 解決的前三個具體問題，而且其他高管講的跟我大致一致。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "A2",
        "version": "full",
        "dimension": "A",
        "text": "公司今年已為 AI 編列具體預算或指定人力（工具費、培訓費或專人工時）。",
        "reverse": false,
        "tolerance": "resource",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "A3",
        "version": "full",
        "dimension": "A",
        "text": "我們談 AI 時，主要議題是省幾個人、降多少成本，很少討論省下的時間要拿去做什麼。",
        "reverse": true,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "A4",
        "version": "full",
        "dimension": "A",
        "text": "最近三個月內，高階主管會議至少有一次實際檢視 AI 專案的進度或成效，不只是口頭提到。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "B1",
        "version": "full",
        "dimension": "B",
        "text": "我們有一份寫下來的清單，列出哪些工作要優先導入 AI，並已排出順序。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "B2",
        "version": "full",
        "dimension": "B",
        "text": "至少有一項核心業務流程，每天或每週都在用 AI 完成其中一個環節，負責人請假時同事也能照做。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "B3",
        "version": "full",
        "dimension": "B",
        "text": "導入 AI 之後，各部門的作業流程與簽核關卡基本上沒有改，只是多了一個工具可用。",
        "reverse": true,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "B4",
        "version": "full",
        "dimension": "B",
        "text": "最近一季內，至少有一個 AI 用法被整理成文件或知識庫，並被其他同事實際拿去用過。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": "知識庫",
        "hint": "把做法、範本、問答整理在共用位置，讓別人能查、能照做。"
      },
      {
        "id": "C1",
        "version": "full",
        "dimension": "C",
        "text": "隨機問三位基層員工，多數能說出自己的工作中哪一件事可以交給 AI 做。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "C2",
        "version": "full",
        "dimension": "C",
        "text": "公司有被指定的人負責帶動同事學 AI，並且有分配工時給他，不是額外加班做。",
        "reverse": false,
        "tolerance": "resource",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "C3",
        "version": "full",
        "dimension": "C",
        "text": "公司買了 AI 工具或開了帳號後，我們通常不知道員工實際用了多少、用得如何。",
        "reverse": true,
        "tolerance": null,
        "pair": "C3↔D4",
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "C4",
        "version": "full",
        "dimension": "C",
        "text": "最近一次招募或晉升評估，我們有把 AI 協作能力或快速學習能力列為考量項目。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "D1",
        "version": "full",
        "dimension": "D",
        "text": "主管能向部屬清楚說明，自己團隊哪些工作必須由人判斷、不能完全交給 AI。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "D2",
        "version": "full",
        "dimension": "D",
        "text": "今年的績效或 KPI 中，至少有一項是衡量 AI 應用成效（效率、品質、處理週期）。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "D3",
        "version": "full",
        "dimension": "D",
        "text": "員工用 AI 省下的時間，通常只是被多分派工作，沒有被認可或另外回饋。",
        "reverse": true,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "D4",
        "version": "full",
        "dimension": "D",
        "text": "我能說出最近一次 AI 導入帶來的具體改善數字（如處理時間縮短多少），而且有資料可佐證。",
        "reverse": false,
        "tolerance": null,
        "pair": "C3↔D4",
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "E1",
        "version": "full",
        "dimension": "E",
        "text": "我需要某位客戶最近一年的往來紀錄時，十分鐘內有人能整理出來，不用到處翻各人的電腦或紙本。",
        "reverse": false,
        "tolerance": null,
        "pair": "E1↔E3",
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "E2",
        "version": "full",
        "dimension": "E",
        "text": "員工工作用的 AI 帳號，大多是公司核准或統一管理的，不是各自註冊的個人帳號。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "E3",
        "version": "full",
        "dimension": "E",
        "text": "想用 AI 分析或自動化時，常因資料散落在各人電腦、紙本或不同系統而卡關。",
        "reverse": true,
        "tolerance": null,
        "pair": "E1↔E3",
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "E4",
        "version": "full",
        "dimension": "E",
        "text": "公司有明確的人（內部或外部夥伴）負責評估、挑選與維護 AI 工具，並有聯絡窗口。",
        "reverse": false,
        "tolerance": "resource",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "F1",
        "version": "full",
        "dimension": "F",
        "text": "公司有書面規則說明哪些資料不能輸入 AI 工具，而且員工簽署過或被正式告知過。",
        "reverse": false,
        "tolerance": "risk",
        "pair": "F1↔F4",
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "F2",
        "version": "full",
        "dimension": "F",
        "text": "對外提供的 AI 產出（報價、合約、報告、客戶信件）送出前，有指定人員檢查，不是靠使用者自己判斷。",
        "reverse": false,
        "tolerance": "risk",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "F3",
        "version": "full",
        "dimension": "F",
        "text": "如果 AI 產出的內容出錯並造成損失，我們已規定由哪個職位負責，而不是說「是 AI 說的」。",
        "reverse": false,
        "tolerance": "risk",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "F4",
        "version": "full",
        "dimension": "F",
        "text": "公司對 AI 的資安、個資、著作權與錯誤資訊風險，目前沒有指定的人在管，出事再處理。",
        "reverse": true,
        "tolerance": "risk",
        "pair": "F1↔F4",
        "hintTerm": "AI 基本法",
        "hint": "與 AI 使用相關的法規方向，不需要先懂條文；此題只問公司有沒有指定的人在留意風險。"
      }
    ],
    "starter": [
      {
        "id": "S1",
        "version": "starter",
        "dimension": "S-goal",
        "text": "我能說出公司目前最耗時、最重複的三件工作。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S2",
        "version": "starter",
        "dimension": "S-goal",
        "text": "我大致知道自己希望 AI 幫公司解決什麼問題（例如少出錯、快一點、少加班）。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S3",
        "version": "starter",
        "dimension": "S-goal",
        "text": "我願意先用小範圍、低成本的方式試試看，不用等一切想清楚才開始。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S4",
        "version": "starter",
        "dimension": "S-people",
        "text": "我自己有興趣學習用 AI，也願意撥時間試用。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S5",
        "version": "starter",
        "dimension": "S-people",
        "text": "我認為多數同事對嘗試新工具的態度是願意試試看的。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S6",
        "version": "starter",
        "dimension": "S-people",
        "text": "公司內至少有一位同事對 AI 或新工具有興趣，也有能力帶頭試。",
        "reverse": false,
        "tolerance": "organization",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S7",
        "version": "starter",
        "dimension": "S-base",
        "text": "公司日常主要紀錄（訂單、客戶、報價、文件）大多已是電子檔，而不是紙本。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S8",
        "version": "starter",
        "dimension": "S-base",
        "text": "公司的工作大致有固定做法，新人看得懂、照著做得出來。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S9",
        "version": "starter",
        "dimension": "S-base",
        "text": "公司有基本的資訊設備（電腦、網路、雲端信箱或雲端硬碟）。",
        "reverse": false,
        "tolerance": null,
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S10",
        "version": "starter",
        "dimension": "S-safe",
        "text": "我清楚知道哪些資料（客戶個資、報價、合約）不能隨便給外部工具。",
        "reverse": false,
        "tolerance": "risk",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S11",
        "version": "starter",
        "dimension": "S-safe",
        "text": "公司願意為 AI 試用撥一小筆預算（哪怕每月只有幾百元工具費）。",
        "reverse": false,
        "tolerance": "resource",
        "pair": null,
        "hintTerm": null,
        "hint": null
      },
      {
        "id": "S12",
        "version": "starter",
        "dimension": "S-safe",
        "text": "遇到問題時，我知道可以找誰協助（內部同事、顧問或資訊廠商）。",
        "reverse": false,
        "tolerance": "resource",
        "pair": null,
        "hintTerm": null,
        "hint": null
      }
    ]
  },
  "dimensions": {
    "full": [
      {
        "id": "A",
        "name": "策略與領導",
        "desc": "有沒有共同方向、預算與高管的實際參與"
      },
      {
        "id": "B",
        "name": "場景與流程",
        "desc": "AI 有沒有進到真實的工作流程"
      },
      {
        "id": "C",
        "name": "人才與能力",
        "desc": "員工會不會用、有沒有人帶"
      },
      {
        "id": "D",
        "name": "績效與制度",
        "desc": "職務、KPI、回饋有沒有跟著改"
      },
      {
        "id": "E",
        "name": "資料與工具",
        "desc": "資料找不找得到、工具有沒有人管"
      },
      {
        "id": "F",
        "name": "治理與風險",
        "desc": "資料規則、複核機制、責任歸屬。"
      }
    ],
    "starter": [
      {
        "id": "S-goal",
        "name": "痛點與目標"
      },
      {
        "id": "S-people",
        "name": "態度與人"
      },
      {
        "id": "S-base",
        "name": "工作基礎"
      },
      {
        "id": "S-safe",
        "name": "安全與資源"
      }
    ]
  },
  "sx": {
    "id": "SX",
    "text": "據你所知，有沒有員工私下用 AI 處理過工作？（有／沒有／不確定）",
    "options": [
      "有",
      "沒有",
      "不確定"
    ],
    "note": "答「有」或「不確定」→ 結果頁顯示治理提醒（私下使用 AI 的資料外流風險），不影響分數"
  },
  "g1": {
    "id": "G1",
    "text": "公司目前使用 AI（如 ChatGPT、Copilot、Gemini）的情況，最接近哪一個？",
    "options": [
      {
        "label": "完全沒有，公司裡沒人用在工作上",
        "goes": "starter"
      },
      {
        "label": "只有少數人私下用，公司沒有統一做法",
        "goes": "full"
      },
      {
        "label": "部分部門或流程有在用",
        "goes": "full"
      },
      {
        "label": "多數部門都在用，且有規則",
        "goes": "full"
      }
    ]
  },
  "p1": {
    "id": "P1",
    "text": "公司員工人數",
    "options": [
      "10 人以下",
      "11–30",
      "31–100",
      "101–300",
      "300 人以上"
    ]
  },
  "p2": {
    "id": "P2",
    "text": "公司所屬產業",
    "options": [
      "製造",
      "批發零售",
      "餐飲服務",
      "營建不動產",
      "資訊科技",
      "金融保險",
      "醫療照護",
      "教育",
      "其他"
    ]
  },
  "needs": {
    "N1": {
      "id": "N1",
      "text": "最希望 AI 先幫公司改善哪些工作？",
      "type": "multi",
      "max": 3,
      "required": true,
      "options": [
        "業務報價與開發",
        "客服與客戶溝通",
        "行政文書與報告",
        "財務會計與報表",
        "人資招募與訓練",
        "採購與庫存",
        "生產排程與品質",
        "研發設計",
        "資料分析與決策",
        "行銷內容",
        "其他"
      ]
    },
    "N2": {
      "id": "N2",
      "text": "最想看到什麼改變？",
      "type": "multi",
      "max": 2,
      "required": true,
      "options": [
        "省時間少加班",
        "降成本",
        "品質更穩少出錯",
        "增加營收",
        "經驗留存與傳承",
        "提升員工能力"
      ]
    },
    "N3": {
      "id": "N3",
      "text": "目前最擔心什麼？",
      "type": "multi",
      "max": 2,
      "required": true,
      "options": [
        "資安與機密外洩",
        "AI 出錯誰負責",
        "員工不會用或抗拒",
        "不知道從哪開始",
        "成本效益不明",
        "怕員工不安",
        "缺人才"
      ]
    },
    "N4a": {
      "id": "N4a",
      "text": "希望多久看到初步成果？",
      "type": "single",
      "required": true,
      "options": [
        "3 個月",
        "半年",
        "一年",
        "不急"
      ]
    },
    "N4b": {
      "id": "N4b",
      "text": "今年預計投入多少？",
      "type": "single",
      "required": true,
      "options": [
        "未編列",
        "10 萬內",
        "10–50 萬",
        "50–200 萬",
        "200 萬以上",
        "不想回答"
      ]
    },
    "N5": {
      "id": "N5",
      "text": "最近哪件事最讓你頭痛、希望 AI 幫得上忙？",
      "type": "text",
      "required": false,
      "maxLength": 300
    },
    "N6": {
      "id": "N6",
      "text": "是否同意由榕耀顧問與你預約 30 分鐘面談？",
      "type": "checkbox",
      "required": false,
      "options": [
        "同意預約",
        "先看報告再說"
      ]
    }
  },
  "copy": {
    "title": "企業 AI 成熟度評測",
    "subtitle": "約 9 分鐘，看看公司 AI 目前做到哪、下一步放在哪。由一位高階主管代表公司填寫。",
    "reminder": "AI 指 ChatGPT、Copilot、Gemini 這類工具。請以最近三個月實際發生的情況回答，不是希望的樣子。需要去問別人才能確定的，請選 2。",
    "lowScoreNote": "如果很多題都不符合，那正是你們下一步的機會，不是分數低。",
    "starterEntry": "還沒開始很正常，我們用比較短、比較白話的題目，幫你看看從哪裡起步。",
    "n5Reminder": "請勿填寫客戶名稱、報價或其他機密資料。",
    "n6Explain": "同意後，榕耀顧問會與您聯繫預約 30 分鐘面談；不同意或先看報告，不影響取得報告。",
    "footer": "本評測為自評工具，結果供參考，不構成專業診斷或法律意見。",
    "terms": {
      "知識庫": "把做法、範本、問答整理在共用位置，讓別人能查、能照做。",
      "AI 基本法": "與 AI 使用相關的法規方向，不需要先懂條文；此題只問公司有沒有指定的人在留意風險。",
      "影子 AI": "員工私下用個人帳號、沒讓公司知道的 AI 使用。"
    }
  },
  "learnerGuide": [
    {
      "title": "這份評測是什麼",
      "body": "從高階主管的視角，看公司目前 AI 做到哪、下一步卡在哪。不是考試，沒有標準答案，也不評價誰對誰錯。"
    },
    {
      "title": "評測目的",
      "body": "多數中小企業已經買了工具、也有人在用，但流程、人才、制度沒有跟上。先看清楚落差，才知道第一步該放在哪裡。"
    },
    {
      "title": "誰來填、怎麼填",
      "body": "由一位高階主管代表整間公司作答。請以最近三個月實際發生的情況回答，不是希望的樣子；需要去問別人才能確定的，請選 2。約 9 分鐘（完整版）或 6 分鐘（起步版）。"
    },
    {
      "title": "評測架構",
      "body": "入口分流（依公司目前使用 AI 的情況）→ 六大構面題組 → 需求與期待（不計分）→ 個人化報告。公司還沒開始用 AI，會走較短的「起步版」，題目用日常語言、不問不適用的事。"
    },
    {
      "title": "六大構面",
      "body": "A 策略與領導：有沒有共同方向、預算與高管的實際參與｜B 場景與流程：AI 有沒有進到真實的工作流程｜C 人才與能力：員工會不會用、有沒有人帶｜D 績效與制度：職務、KPI、回饋有沒有跟著改｜E 資料與工具：資料找不找得到、工具有沒有人管｜F 治理與風險：資料規則、複核機制、責任歸屬。"
    },
    {
      "title": "四個階段",
      "body": "AI 觀望期 → AI 試用探索期 → AI 流程整合期 → AI 組織進化期。階段沒有好壞，代表目前最適合做的事不同。"
    },
    {
      "title": "設計依據",
      "body": "三層能力：會用工具 → 會嵌進流程 → 會改流程；AI 是增強人的能力，不是只用來替代人；AI 可以協助判斷，但責任仍歸於人。"
    },
    {
      "title": "你會拿到什麼",
      "body": "六構面雷達圖、目前所在階段、最需要先補的兩個構面，以及依你勾選的期待整理出的「第一步」建議。"
    },
    {
      "title": "資料如何使用",
      "body": "您的作答與需求僅供本平台管理者（榕耀顧問）查看與分析。是否同意顧問聯繫、預約 30 分鐘面談，由您另外勾選，不影響取得報告。請勿在文字欄位填寫客戶名稱或機密資料。"
    }
  ],
  "adminGuide": [
    {
      "title": "設計邏輯",
      "body": "1) 獨立新題組，不動既有 18 題快速評估。2) 完整版 24 題＝6 構面×4 題，每構面 1 題反向題，其餘題目皆為「可驗證、限定時間」的行為描述，降低自評美化。3) 起步版 12 題無反向題，避免零導入公司因反向題被灌高分。4) 需求模組不計分，作為面談素材。"
    },
    {
      "title": "計分",
      "body": "完整版 24～120 分（反向題以 6−分數計分）；構面 4～20 分，另以平均分判讀。起步版 12～60 分。等級切點存設定檔，累積 10 份以上作答後再校準。"
    },
    {
      "title": "承受度（不加題）",
      "body": "資源／組織／風險三種承受度，由既有題目與 N4 換算成紅黃綠燈，見「承受度對照」。"
    },
    {
      "title": "一致性檢查",
      "body": "3 組配對題，反向換算後差距 ≥3 只標記、不扣分，見「一致性檢查」。"
    },
    {
      "title": "時間預估",
      "body": "完整版：說明＋分流＋基本資料約 1 分鐘、24 題約 6 分鐘、需求模組約 2 分鐘，合計約 9 分鐘。起步版：1＋3＋2 ＝ 約 6 分鐘。試填若超過 10 分鐘，先刪 B4、F4。"
    },
    {
      "title": "限制與提醒",
      "body": "屬自評，會有美化與認知落差，面談是最後一道校驗。個資、聯絡同意與隱私條款（現行 2026-12-18.2）需隨新資料欄位改版；此為設計提醒，非法律意見，上線前建議請熟悉個資法的專業人士確認。"
    }
  ],
  "toleranceLabels": {
    "resource": "資源承受度",
    "organization": "組織承受度",
    "risk": "風險承受度"
  },
  "toleranceNotes": {
    "resource": "預算、專人、時間夠不夠撐一個試點",
    "organization": "高管有沒有共識、員工吃不吃得下",
    "risk": "出錯、資安、責任歸屬有沒有底線"
  },
  "settings": {
    "full": {
      "levels": [
        {
          "id": "watch",
          "label": "AI 觀望期",
          "min": 24,
          "max": 47,
          "desc": "AI 還停留在個人零星嘗試或尚未開始，公司層面尚無共同方向。現在最划算的，是先選一件事小範圍試。"
        },
        {
          "id": "trial",
          "label": "AI 試用探索期",
          "min": 48,
          "max": 71,
          "desc": "有人在用、有些嘗試，但還沒變成公司的做法。下一步是把零散用法收斂成共同做法。"
        },
        {
          "id": "integrate",
          "label": "AI 流程整合期",
          "min": 72,
          "max": 95,
          "desc": "部分核心流程已用 AI，並開始有規則、有人負責。下一步是把績效、制度與治理補齊。"
        },
        {
          "id": "evolve",
          "label": "AI 組織進化期",
          "min": 96,
          "max": 120,
          "desc": "AI 已進入流程、績效與治理，公司在持續調整做法。下一步是擴散成效並持續檢視風險。"
        }
      ]
    },
    "starter": {
      "levels": [
        {
          "id": "base",
          "label": "先打底",
          "min": 12,
          "max": 29,
          "desc": "先把紀錄電子化、工作做法寫下來、確認資料規則，再談 AI。"
        },
        {
          "id": "start",
          "label": "可以起步",
          "min": 30,
          "max": 44,
          "desc": "條件大致夠，適合挑一件最耗時的工作做小型試點。"
        },
        {
          "id": "ready",
          "label": "條件具備",
          "min": 45,
          "max": 60,
          "desc": "基礎、態度與資源都到位，可以直接設計第一個試點，三個月後建議改填完整版。"
        }
      ],
      "stage": "AI 觀望期"
    },
    "dimensionBands": [
      {
        "min": 1.0,
        "label": "起步"
      },
      {
        "min": 2.5,
        "label": "摸索中"
      },
      {
        "min": 3.5,
        "label": "成形"
      },
      {
        "min": 4.3,
        "label": "領先"
      }
    ],
    "lights": {
      "redBelow": 2.5,
      "greenFrom": 3.5
    },
    "budgetScores": {
      "未編列": 1,
      "10 萬內": 2,
      "10–50 萬": 3,
      "50–200 萬": 4,
      "200 萬以上": 5
    },
    "consistencyGap": 3,
    "weakDimensionBelow": 2.5,
    "followUpLimit": 6,
    "rules": [
      {
        "priority": 1,
        "all": [
          {
            "type": "flag"
          }
        ],
        "id": "R1",
        "condition": "一致性旗標被觸發",
        "ask": "請對方說明該兩題的實際情況，各舉一個最近的例子",
        "tone": "直白"
      },
      {
        "priority": 2,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "F"
          },
          {
            "type": "n3Includes",
            "value": "資安與機密外洩"
          }
        ],
        "id": "R2",
        "condition": "構面 F 平均 <2.5 且 N3 含「資安與機密外洩」",
        "ask": "請他舉最近一次最擔心資料外流的具體場景",
        "tone": "直白"
      },
      {
        "priority": 3,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "F"
          },
          {
            "type": "n3Includes",
            "value": "AI 出錯誰負責"
          }
        ],
        "id": "R3",
        "condition": "構面 F 平均 <2.5 且 N3 含「AI 出錯誰負責」",
        "ask": "如果 AI 產出的報價出錯，現在誰會被問責？有沒有人複核？",
        "tone": "直白"
      },
      {
        "priority": 4,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "A"
          },
          {
            "type": "n4bIs",
            "value": "未編列"
          }
        ],
        "id": "R4",
        "condition": "構面 A 平均 <2.5 且 N4b＝未編列",
        "ask": "若只做一個三個月試點，誰拍板、預算從哪來？",
        "tone": "直白"
      },
      {
        "priority": 5,
        "all": [
          {
            "type": "itemAtMost",
            "id": "A1",
            "value": 2
          }
        ],
        "id": "R5",
        "condition": "A1 ≤2（高管共識弱）",
        "ask": "其他高管對 AI 要解決的前三個問題，看法一致嗎？差在哪？",
        "tone": "直白"
      },
      {
        "priority": 6,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "C"
          },
          {
            "type": "n3Includes",
            "value": "員工不會用或抗拒"
          }
        ],
        "id": "R6",
        "condition": "構面 C 平均 <2.5 且 N3 含「員工不會用或抗拒」",
        "ask": "哪個部門最抗拒？抗拒的是工具、工作量，還是怕被取代？",
        "tone": "直白"
      },
      {
        "priority": 7,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "D"
          },
          {
            "type": "n2Includes",
            "value": "省時間少加班"
          }
        ],
        "id": "R7",
        "condition": "構面 D 平均 <2.5 且 N2 含「省時間少加班」",
        "ask": "員工用 AI 省下的時間，現在實際流向哪裡？",
        "tone": "直白"
      },
      {
        "priority": 8,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "B"
          },
          {
            "type": "n1Any"
          }
        ],
        "id": "R8",
        "condition": "構面 B 平均 <2.5 且 N1 有勾選",
        "ask": "針對 N1 第一順位流程：現在誰做、一週花多少時間、哪一步最卡？",
        "tone": "直白"
      },
      {
        "priority": 9,
        "all": [
          {
            "type": "dimAvgBelow",
            "dim": "E"
          },
          {
            "type": "n1IncludesAny",
            "values": [
              "業務報價與開發",
              "財務會計與報表"
            ]
          }
        ],
        "id": "R9",
        "condition": "構面 E 平均 <2.5 且 N1 含財務／業務相關",
        "ask": "相關資料現在放哪、誰維護、換人時怎麼交接？",
        "tone": "直白"
      },
      {
        "priority": 10,
        "all": [
          {
            "type": "n4aIs",
            "value": "3 個月"
          },
          {
            "type": "lightIs",
            "tolerance": "resource",
            "light": "red"
          }
        ],
        "id": "R10",
        "condition": "N4a＝3 個月 且 資源承受度紅燈",
        "ask": "期待三個月見效，但人力與預算撐不住：要縮範圍還是補資源？",
        "tone": "直白"
      },
      {
        "priority": 11,
        "any": [
          {
            "type": "n3Includes",
            "value": "不知道從哪開始"
          },
          {
            "type": "starter"
          }
        ],
        "id": "R11",
        "condition": "N3 含「不知道從哪開始」或起步版",
        "ask": "最近三個月最耗時、最重複的三件工作是什麼？",
        "tone": "直白"
      },
      {
        "priority": 12,
        "all": [
          {
            "type": "n5Filled"
          }
        ],
        "id": "R12",
        "condition": "N5 有填寫",
        "ask": "針對他寫的那件事：發生頻率、影響多大、試過什麼？",
        "tone": "直白"
      }
    ]
  }
};
