import { useEffect, useRef } from 'react';

const CONTENT = {
  user: {
    role: '一般用戶',
    summary: '你可以完成評量題目、查看個人分析報告、追蹤成長趨勢，並閱讀教練給你的評語與建議。',
    sections: [
      {
        title: '功能地圖',
        items: [
          { label: '我的評量', desc: '選擇題庫開始作答，可多次重測。若你屬於某個班別，課前／課後身份會由班別階段自動判定；未加入班別時可自行切換。' },
          { label: '送出後', desc: '成績會就地顯示在同一頁，點「查看完整分析」才會離開，確保你至少能看到這次的分數與落點。' },
          { label: '我的分析', desc: '查看最新得分、構面落點、歷次趨勢與教練評語。作答紀錄任一列都可點開查看該次的完整報告，不只最新一筆。' },
          { label: '360° 評測', desc: '請別人也回答同一份評量，看見自評與他評的落差；也可以替同班的人評分。只有標示「支援 360° 多元評測」的評量能用，評分對象限定為同一班級的成員，所以需要先加入班級。選好對象與關係即直接開始作答。' },
          { label: '我的學習', desc: '看完分析之後怎麼往下做：把報告下方推薦的延伸閱讀存成學習清單，把想改變的事設成發展目標與行動項目。' },
          { label: '評測說明', desc: '每份評測都有說明頁（在看什麼、題數、結果怎麼讀）：在「我的評量」卡片按「先了解這份評測」，或在報告頁按「看這份評測怎麼讀」。' },
          { label: '個人設定', desc: '修改姓名、設定預設評量、更改密碼。' },
        ],
      },
      {
        title: '名詞解釋',
        items: [
          { label: '構面', desc: '評量將能力分成多個面向（如「溝通協作」、「決策判斷」），每個構面由數道題目組成。' },
          { label: '結果的呈現方式', desc: '評量的結果有三種：分數型（AI 全方位職能、L9D）會給整體落點與構面等級；風格型（DISC、識己®）呈現你的風格或原型，沒有高低；領導力羅盤與接班準備度評測不做總分，只呈現輪廓與傾向。' },
          { label: '落點等級與百分位', desc: '只有分數型評量才有。落點等級依總分劃分階段（例如 L9D 的探索期、發展期、精熟期、卓越）；百分位是你的分數在所有填答者中的相對位置，70% 表示超越了 70% 的填答者。' },
          { label: '應變環、養成環與張力', desc: '領導力羅盤的用語：應變環（洞察、聚焦、授權、凝聚）是反應要快，養成環（學習、穩定、育才、傳承）是培育要久；「張力」是兩端都有價值、需要取捨的行為（例如聚焦與彈性），看的是取向，不是高低。' },
          { label: '課前 / 課後', desc: '有加入班別時由班別目前所處的階段自動判定；未加入班別的自主重測則自行選擇，第一次為「課前」基準、最新一次為「課後」，兩者相減即為學習成長幅度。' },
          { label: '360° 與匿名', desc: '除自評外，由主管、同儕、部屬分別填寫，提供多角度回饋。他人的評分對被評者匿名呈現；領導力羅盤另有規則：同一類評分者滿 3 位才單獨顯示，上級的評分須經你同意才顯示。' },
          { label: '掃碼加入班級', desc: '用手機掃描教練提供的報到 QR Code（或點連結）後，註冊或登入帳號即可自動加入該班級並直接開始作答。' },
        ],
      },
      {
        title: '常見問題',
        items: [
          { label: '可以重新作答嗎？', desc: '可以。點「重新作答」即可再次填寫，每次結果都會保留在歷史紀錄。' },
          { label: '評語是誰寫的？', desc: '教練（coach 角色）針對你的作答結果撰寫個人評語與精進建議。' },
          { label: '分數多久更新一次？', desc: '送出後立即計算，分析頁面即時反映最新結果。' },
          { label: '作答到一半離開，會不會不見？', desc: '不會。作答進度會自動儲存在你的瀏覽器，下次回來可以繼續；但換了瀏覽器或裝置就不會帶過去，也不要用無痕視窗作答。' },
          { label: '我還沒加入班級，可以做什麼？', desc: '可以自己作答、看分析、設定目標與使用學習清單。需要班級的是 360° 評測與課前／課後的班級追蹤；向教練索取報到 QR Code 或連結即可加入。' },
          { label: '報到連結顯示已失效怎麼辦？', desc: '教練可能已重新產生或撤銷了該連結，請直接向講師確認最新的 QR Code；你仍可用原有帳號密碼正常登入。' },
        ],
      },
    ],
  },
  coach: {
    role: '教練',
    summary: '教練功能依工作分頁：班級總覽、會談、報到與名單、施測與提醒、評量設定、360° 進度。電腦與平板在左側選單切換，手機在畫面底部切換（其餘在「更多」）。',
    sections: [
      {
        title: '功能地圖',
        items: [
          { label: '專案', desc: '把同一個客戶的班級與敬業度調查放在一起看進度。專案可有多位教練，但各自仍只看得到自己的班。' },
          { label: '班級總覽', desc: '選定班別後預設看到的畫面：已填答／已寫評語人數（KPI 主指標）、班級雷達圖、構面 × 成員熱力圖（一眼看出哪個構面弱、是誰拉低的）、成員比較表（含達成率長條、與班平均差距、評語已寫／未寫），以及班級整體評語欄位。' },
          { label: '查看成員報告', desc: '在成員比較表點「查看」，會開啟報告＋評語合一的側邊抽屜：左邊是該學員完整報告（雷達圖、構面分數、其他教練的評語），右邊直接寫或編輯你的評語，並可用上一位／下一位在成員間切換，不必關掉重找。' },
          { label: '批次匯出／班級報告', desc: '總覽右上角「批次匯出個人報告」可一次列印全班每位成員的個人報告；「產出班級專業分析報告」則產出整班彙整的 PDF。' },
          { label: '會談', desc: '安排一對一或團隊會談、寫教練筆記、看學員的會後反思。' },
          { label: '報到與名單', desc: '報到 QR Code、客戶名單（比對、邀請、排除）、目前成員、搜尋加入與 CSV 匯出。' },
          { label: '施測與提醒', desc: '施測時間軸（開始／截止日期、發佈成果）、自動提醒、課後問卷。' },
          { label: '評量設定', desc: '專屬班級、目標人數、重點構面與訓練備注、學習發展方式、360° 評分者安排。' },
          { label: '360° 進度', desc: '以表格顯示每位學員在各評測角色（自評／主管／同儕／部屬）的完成狀態，並可展開查看 360° 分析。' },
        ],
      },
      {
        title: '名詞解釋',
        items: [
          { label: '待加入成員', desc: 'Email 已被登錄於班別，但該用戶尚未完成帳號註冊。待其註冊後自動加入班級，無需手動操作。' },
          { label: '個人評語 vs 班級評語', desc: '個人評語在報告側邊抽屜中針對單一學員撰寫，儲存在其作答紀錄上；班級評語在「總覽」底部填寫，是針對整個班別的整體觀察，學員進入分析頁時都能看到。' },
          { label: '構面 × 成員熱力圖', desc: '橫軸是構面、縱軸是成員，色塊越紅代表分數越低、越綠代表越高，用來快速定位這班哪個構面弱、是被誰拉低的。' },
          { label: '重點構面', desc: '教練可標記本班訓練重點的構面，並填寫各構面的訓練重點備注，供學員在分析頁參考。' },
          { label: '報到代碼', desc: '每個班別同時只有一組有效代碼；按「重新產生」會讓舊的 QR Code／連結立即失效，「撤銷」則暫時停用，之後仍可重新產生新代碼。首次產生代碼時，若班別尚未設定開始日期，系統會自動開啟作答期間，避免學員掃碼後看到「尚未開放作答」。' },
        ],
      },
      {
        title: '常見問題',
        items: [
          { label: '可以查看學員的答題內容嗎？', desc: '目前只能看到最終計分結果，無法查看每道題的作答選項。' },
          { label: '如何新增班別成員？', desc: '在「報到與名單」的成員管理區塊勾選已註冊用戶，或在批量匯入區填入姓名、Email，尚未註冊者列為「待加入」；也可以直接請學員掃報到 QR Code 自行加入。' },
          { label: '如何知道哪些學員還沒寫評語？', desc: '在「班級總覽」的 KPI 區塊看整班「已寫評語」人數，或在成員比較表的「評語」欄位看每個人是「已寫」還是「未寫」。' },
          { label: '360° 評測角色如何分配？', desc: '由學員自行於「360° 評測」頁面選擇要評測的對象與角色關係，選好後直接進入作答，教練目前無法代為指派。' },
          { label: '學員一次上多個梯次會混在一起嗎？', desc: '不會。每筆作答都會綁定當時所屬的班別，即使日後調整成員名單或該學員又報名新的梯次，各梯次的成績與報告仍會分開留存。' },
        ],
      },
    ],
  },
  admin: {
    role: '管理員',
    summary: '你可以管理評量的啟用狀態、查看整體統計、調整用戶角色，以及產生密碼重設連結。',
    sections: [
      {
        title: '功能地圖',
        items: [
          { label: '評量開關', desc: '管理後台頁首常駐區塊（不論切換到哪個分頁都看得到），可啟用或停用各評量，停用後一般用戶的首頁將不再顯示該評量。' },
          { label: '整體統計', desc: '依選取的評量顯示 KPI 指標、構面達成率雷達圖、落點等級分佈，以及可搜尋、依欄位排序的填答者明細表（可匯出 CSV）。' },
          { label: '用戶角色管理', desc: '可搜尋姓名或 Email、依欄位排序；變更用戶為「教練」或還原「一般用戶」，並可產生密碼重設連結交由用戶自行重設。' },
        ],
      },
      {
        title: '名詞解釋',
        items: [
          { label: 'KPI 計算基準', desc: '所有 KPI 均以「每位用戶最新一筆作答」為母體，重複作答者只計算最新一次，避免數據失真。' },
          { label: '密碼重設連結', desc: '點擊「產生重設連結」後，複製連結傳送給用戶。連結有時效限制，過期後需重新產生。' },
        ],
      },
      {
        title: '常見問題',
        items: [
          { label: '如何新增管理員？', desc: '目前管理員帳號由伺服器環境變數設定（ADMIN_EMAIL），無法在後台直接新增。' },
          { label: '停用評量後學員的歷史資料會消失嗎？', desc: '不會。停用只是從首頁隱藏，歷史作答與分析資料完整保留。' },
          { label: '如何查看某位用戶的詳細作答？', desc: '目前管理後台僅顯示最新作答的彙整資訊，無法查看每道題的回答。' },
        ],
      },
    ],
  },
};

export default function HelpModal({ role = 'user', onClose }) {
  const overlayRef = useRef(null);
  const content = CONTENT[role] ?? CONTENT.user;

  useEffect(() => {
    const handleKey = (e) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', handleKey);
    return () => document.removeEventListener('keydown', handleKey);
  }, [onClose]);

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/50 px-4 py-8 backdrop-blur-sm"
      onClick={(e) => { if (e.target === overlayRef.current) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-modal-title"
        className="w-full max-w-xl rounded-2xl bg-white shadow-2xl"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4">
          <div>
            <h2 id="help-modal-title" className="text-base font-extrabold text-slate-800">
              使用說明
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">目前角色：{content.role}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉說明"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        </div>

        <div className="px-6 py-5 space-y-5 max-h-[70vh] overflow-y-auto">
          <p className="text-sm text-slate-600">{content.summary}</p>

          {content.sections.map((sec) => (
            <section key={sec.title}>
              <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-400">
                {sec.title}
              </h3>
              <dl className="space-y-2">
                {sec.items.map((item) => (
                  <div key={item.label} className="rounded-lg bg-slate-50 px-3 py-2">
                    <dt className="text-xs font-semibold text-slate-700">{item.label}</dt>
                    <dd className="mt-0.5 text-xs text-slate-500">{item.desc}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>

        <div className="border-t border-slate-100 px-6 py-3 text-right">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-ink-700 px-4 py-1.5 text-sm font-semibold text-white hover:bg-ink-900"
          >
            關閉
          </button>
        </div>
      </div>
    </div>
  );
}
