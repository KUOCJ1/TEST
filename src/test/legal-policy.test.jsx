import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
// ?raw：把伺服器那份常數檔當文字讀進來比對（不必真的 import 後端程式）。
import serverPolicySource from '../../server/src/lib/policy.js?raw';
import LegalPage from '../survey/marketing/LegalPage';
import ConsentGate from '../survey/legal/ConsentGate';
import LoginPage from '../survey/auth/LoginPage';
import { AuthContext } from '../survey/auth/useAuth';
import {
  POLICY_VERSION, POLICY_META, isPolicyDraft, needsConsent, needsConsentGate,
  PRIVACY_SECTIONS, TERMS_SECTIONS,
} from '../survey/legal/policy';

// Sprint 12：隱私權政策與註冊同意。

const READY = { status: 'published', operatorName: '範例顧問股份有限公司', contactEmail: 'privacy@example.com', effectiveDate: '2026-10-16' };

describe('政策版本與同意判斷', () => {
  it('前後端的 POLICY_VERSION 必須一致（server/src/lib/policy.js）', () => {
    const serverVersion = serverPolicySource.match(/POLICY_VERSION\s*=\s*'([^']+)'/)?.[1];
    expect(serverVersion).toBe(POLICY_VERSION);
  });

  it('草稿判斷：狀態不是 published，或經營者／聯絡信箱沒填，都算草稿', () => {
    expect(isPolicyDraft(READY)).toBe(false);
    expect(isPolicyDraft({ ...READY, status: 'draft' })).toBe(true);
    expect(isPolicyDraft({ ...READY, operatorName: '  ' })).toBe(true);
    expect(isPolicyDraft({ ...READY, contactEmail: '' })).toBe(true);
    // 負責人確認後已公開（2026-10-17）：經營者與聯絡信箱都填了，狀態是 published，閘門對既有用戶生效。
    expect(POLICY_META.status).toBe('published');
    expect(POLICY_META.operatorName.trim()).not.toBe('');
    expect(POLICY_META.contactEmail.trim()).not.toBe('');
    expect(isPolicyDraft(POLICY_META)).toBe(false);
    expect(needsConsentGate({}, POLICY_META)).toBe(true);
  });

  it('needsConsent：沒有紀錄或版本落後才需要；needsConsentGate 在草稿時不擋既有用戶', () => {
    const ok = { consent: { version: POLICY_VERSION } };
    expect(needsConsent(null)).toBe(false);
    expect(needsConsent({})).toBe(true);
    expect(needsConsent({ consent: { version: '2020-01-01' } })).toBe(true);
    expect(needsConsent(ok)).toBe(false);
    expect(needsConsentGate({}, READY)).toBe(true);
    expect(needsConsentGate(ok, READY)).toBe(false);
    expect(needsConsentGate({}, { ...READY, status: 'draft' })).toBe(false);
  });
});

describe('政策內容與實際行為一致（關鍵揭露都在）', () => {
  const textOf = (sections) => JSON.stringify(sections);

  it('領導力羅盤與接班準備度評測（2026-10-18 改版）：揭露新增的資料與可見對象', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['職涯意向資料', '去留想法', '上級評分顯示同意', '同一類達 3 位', '須由你同意', '稽核紀錄', '教練只看到彙整結果', '不是人才評分']) expect(t).toContain(k);
    const terms = textOf(TERMS_SECTIONS);
    expect(terms).toContain('領導力羅盤');
    expect(terms).toContain('接班準備度評測');
    expect(POLICY_VERSION).toBe('2026-12-31.1');
  });

  it('LINE 提醒（2026-12-05 改版）：揭露蒐集的識別碼、第三方、傳送內容、保存與解除', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['LINE 使用者識別碼', 'Messaging API', '主動綁定', '不傳送你的作答、分數或評語內容', '每位學員每週最多 1 則', '自動提醒紀錄', '最近 90 天', '封鎖官方帳號']) expect(t).toContain(k);
  });

  it('隱私升級（2026-12-05.2）：揭露兩步驟驗證、定期清理與保存天數、閒置帳號（未啟用）、帳號安全措施', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['兩步驟驗證', '備用碼的雜湊值', '稽核紀錄保留 365 天', '定期清理', '延伸閱讀的點擊紀錄（365 天）', '未啟用', '登出所有其他裝置', '常見的弱密碼']) expect(t).toContain(k);
  });

  it('Google 登入與會員資料（2026-12-18.1）：揭露 Google 回傳的內容、不取得密碼、會員資料欄位與可見範圍', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['帳號識別碼', '不會取得你的 Google 密碼', '會員資料', '公司／組織、職稱', '教練看不到']) expect(t).toContain(k);
  });

  it('AI 小幫手（2026-12-18.3）：政策寫明傳送評測結果摘要（總分、構面分數）給第三方 AI 服務、可在個人設定關閉；條款同步', () => {
    const p = textOf(PRIVACY_SECTIONS);
    for (const k of ['**AI 小幫手**：使用時', '各構面分數', '不含姓名與 Email', '個人設定 → AI 小幫手', '不會再傳送任何資料給第三方 AI 服務']) expect(p).toContain(k);
    const terms = textOf(TERMS_SECTIONS);
    expect(terms).toContain('當次評測結果摘要會送往第三方 AI 服務');
    expect(terms).toContain('個人設定 → AI 小幫手');
  });

  it('企業 AI 成熟度評測（2026-12-18.4）：政策寫明蒐集的欄位、只有管理者看、同意聯繫另外勾選、保存期限、不傳第三方；條款列入服務內容', () => {
    const p = textOf(PRIVACY_SECTIONS);
    for (const k of ['企業 AI 成熟度評測', '預算區間', '只有管理者（榕耀顧問）看得到', '另外勾選同意由榕耀顧問聯繫', '面談預備單', '已送出的作答保存 2 年', '90 天沒更新就刪除', '不會傳給 AI 小幫手或其他第三方服務']) expect(p).toContain(k);
    expect(textOf(TERMS_SECTIONS)).toContain('企業 AI 成熟度評測');
  });

  it('Google 登入說明（2026-12-18.2）：政策與條款都寫明只取得姓名與 Email、不取得其他 Google 資料、先同意才建帳號', () => {
    const p = textOf(PRIVACY_SECTIONS);
    for (const k of ['我們取得 Google 帳號的姓名與 Email', '不取得其他 Google 資料', '不保存 Google 的存取權杖', '先同意本政策與服務條款才會建立帳號']) expect(p).toContain(k);
    expect(textOf(TERMS_SECTIONS)).toContain('使用 Google 登入時，我們取得 Google 帳號的姓名與 Email，不取得其他 Google 資料');
  });

  it('AI 成熟度活動（2026-12-17.1）：揭露報名欄位、用途、Google、保存 2 年與行銷同意', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['活動報名資料（AI 成熟度評估）', '電話或 LINE ID', '只作答、沒有留資料時', '另外勾選同意', 'Google 日曆的預約頁', '保存 2 年']) expect(t).toContain(k);
  });

  it('你公司的窗口（2026-12-31.1）：定稿文字在正確章節', () => {
    const sec = (list, id) => textOf(list.find((x) => x.id === id));
    expect(sec(PRIVACY_SECTIONS, 'collect')).toContain('窗口的姓名、Email、接受邀請與同意保密聲明的時間、查看進度頁與催辦的次數');
    expect(sec(PRIVACY_SECTIONS, 'visibility')).toContain('貴公司指定的窗口看得到你的姓名、Email、是否加入班級、是否完成主要評量，以及上次由人工寄出提醒的時間；看不到分數、作答與完成時間');
    expect(sec(PRIVACY_SECTIONS, 'visibility')).toContain('經教練授權時，窗口可以提供你的姓名與 Email 寄送邀請、把你移出或恢復到班級名單，以及指定你的直屬主管；移出不會刪除你的資料。課程結束後，教練可以把全班的彙總報告提供給窗口，內容只有 3 人以上的平均與人數，不含任何人的姓名與個人分數。');
    expect(sec(PRIVACY_SECTIONS, 'retention')).toContain('已結束的窗口關係（結束滿 1 年後）、過期的窗口邀請（過期後 90 天）、人工提醒的時間紀錄（90 天）');
    expect(sec(TERMS_SECTIONS, 'manager-duty')).toContain('以公司窗口身分使用本平台者，僅得將完成狀態用於課程推動');
  });

  // 律師 2026-12-25 看過（CJ哥 轉達）：依目前漏斗補上實際的資料流向，條款不再點名已下架題庫的品牌。
  it('活動漏斗與條款品牌（2026-12-29.1）：定稿文字在正確章節，舊說法不再出現', () => {
    const sec = (list, id) => textOf(list.find((x) => x.id === id));
    const expected = {
      collect: ['聯絡進度（狀態、備註、下次聯絡日）', '聯絡進度由我們記錄'],
      purpose: ['不做也可以預約', '依公司名稱或 Email 把兩邊的資料併在同一家公司底下'],
      visibility: ['拿到你的報告連結的人，看得到報告上的公司名稱與評估結果'],
      'third-parties': ['即使你沒有預約，Google 也會收到你的 IP', '不含 18 題的逐題作答', '通知信給我們的聯絡窗口'],
      retention: ['聯絡進度在同一家公司已沒有任何名單資料時一併刪除'],
    };
    for (const [id, list] of Object.entries(expected)) for (const k of list) expect(sec(PRIVACY_SECTIONS, id), `${id}：${k}`).toContain(k);
    expect(sec(TERMS_SECTIONS, 'service')).toContain('免費 AI 成熟度量表');
    expect(sec(TERMS_SECTIONS, 'ip')).toContain('你的作答資料屬於你');
    expect(textOf([PRIVACY_SECTIONS, TERMS_SECTIONS])).not.toMatch(/診斷聊|經贏|九大構面/);
  });

  // 律師 2026-12-24 確認的文字：逐句比對，放錯章節或改字都會失敗。
  it('備課助手、主管角色、敬業度調查（2026-12-24.1）：定稿文字逐句都在正確的章節', () => {
    const sec = (list, id) => textOf(list.find((x) => x.id === id));
    const expected = {
      collect: [
        '你所屬班級的教練或管理員指定的直屬主管姓名、Email、指定與結束時間；你同意分享哪些評測摘要與同意、收回的時間。你若是主管：接受邀請與同意保密聲明的時間與版本',
        '你分享領導力羅盤時，同儕與部屬合併的他評平均，以及計算時用了哪幾筆評分的內部編號',
        '你填寫的發展重點、目標、行動、需要的支持、成功指標與完成日，勾選的進度，你和主管寫的追蹤紀錄，以及主管的確認與退回意見；主管上次提醒你的時間',
        '發展計畫的送出、確認、退回與提醒，以 Email 或 LINE 寄給你或你的主管，內容不含計畫文字與分數；你可以在個人設定關閉',
        '邀請名單：你任職的組織提供的姓名、Email、部門、課別與層級。作答：只保存各單位（或各層級，每份調查擇一）每一題的合計人數，以及不連結單位與時間的文字意見；不記錄是誰填的',
      ],
      visibility: [
        '**直屬主管。** 班級指定你的直屬主管後，他看得到你的姓名、Email、班級與期間、班級評測是否完成，以及你送出的發展計畫。評測摘要只有在你逐份勾選同意後才看得到，你可以隨時收回，收回後立即看不到。主管看不到逐題作答、個別 360° 評分與評分者、教練評語與筆記、會談反思、你的個人發展目標、AI 對話、問卷答案、接班準備度與企業 AI 成熟度。360° 他評人數不足時，主管同樣看不到',
        '領導力羅盤的他評，主管只看得到同儕與部屬合併的平均，固定在你同意分享的當下，之後新增的評分不會更新；為了避免推估出個別評分者，重新分享後數字可能沿用先前的結果或不顯示',
        '發展計畫的草稿只有你看得到。送出後，直屬主管可以查看、確認或退回並寫追蹤紀錄；所屬班級的教練可以查看計畫內容，但看不到追蹤紀錄與退回意見。更換主管後，新主管可以看到你已送出的計畫與先前的追蹤紀錄，原主管立即看不到',
        '敬業度調查的結果只給平台管理員與被指派的教練，並可由其提供給你任職的組織。少於 5 人的單位或層級不顯示。文字意見滿 5 則才顯示，原文只有平台管理員與被指派的教練看得到，你的主管看不到',
      ],
      'third-parties': [
        '協助教練準備一對一對話',
        '教練使用備課助手時：評量名稱、你自評的構面分數與等級、教練填寫的本次主題。不含你的姓名、Email、逐題作答、他人對你的評分、接班準備度與企業 AI 成熟度',
        '你關閉 AI 小幫手後，教練也不能用你的評測摘要請 AI 備課；教練只會看到「目前無法產生備課草稿」，不會看到原因。',
      ],
      retention: [
        '已結束的主管關係（結束滿 1 年後；同時刪除他評平均的數字，僅保留防止推估用的內部編號，直到你刪除帳號或評分紀錄刪除為止）、過期的主管邀請（過期滿 90 天後）、',
        '敬業度調查的邀請名單與連結（截止滿 30 天後）、未發出的名單（90 天未更新後）、作答合計與文字意見（截止滿 1 年後）、',
        '班級封存滿 1 年後，該班的發展計畫一併刪除。主管刪除帳號時，他在你計畫裡寫的追蹤紀錄會保留，但移除姓名',
      ],
      rights: ['敬業度調查沒有記錄哪一份是誰填的，因此無法依你的請求查詢、更正或刪除作答；邀請名單仍可依請求查詢與刪除'],
    };
    for (const [id, texts] of Object.entries(expected)) for (const t of texts) expect(sec(PRIVACY_SECTIONS, id)).toContain(t);
    expect(sec(TERMS_SECTIONS, 'ai')).toContain('教練備課助手產生的內容是草稿，由教練自行判斷與修改後使用。');
    const duty = TERMS_SECTIONS.find((x) => x.id === 'manager-duty');
    expect(duty.title).toBe('八、主管與公司窗口的保密義務');
    expect(textOf(duty)).toContain('以主管身分使用本平台者，僅得將成員資料用於員工發展，不得作為考核、調薪、升遷或解僱之依據，亦不得揭露予第三人或要求成員分享');
    const no = '一二三四五六七八九十'.split('').concat('十一', '十二');
    for (const list of [PRIVACY_SECTIONS, TERMS_SECTIONS]) list.forEach((x, i) => expect(x.title.startsWith(`${no[i]}、`)).toBe(true));
  });

  it('追蹤 360°（2026-12-05.3）：揭露蒐集內容、匿名呈現與教練可見範圍', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['追蹤 360°', '你挑選的評分者', '全部回覆或截止後才顯示', '追蹤 360°** 的彙總結果']) expect(t).toContain(k);
  });

  it('隱私權政策揭露第三方（OpenRouter、第二大腦、SMTP）與傳送內容，且不送姓名與 Email', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['OpenRouter', '第二大腦', 'SMTP', '不送出姓名與 Email', '不含任何個人資料']) expect(t).toContain(k);
  });

  it('揭露誰看得到：教練與管理者可辨識他評評分者；教練只能邀請已有帳號的人，本人接受才入班', () => {
    const t = textOf(PRIVACY_SECTIONS);
    expect(t).toContain('可辨識評分者的身分');
    expect(t).toContain('教練不能直接把已有帳號的人加進班級');
    expect(t).toContain('邀請紀錄');
  });

  it('如實說明保存與刪除：自助下載與刪除（7 天可取消、他評去識別化）、沒有自動清除期限、備份輪替', () => {
    const t = textOf(PRIVACY_SECTIONS);
    expect(t).toContain('尚未設定自動清除期限');
    for (const k of ['自助下載', '自助刪除帳號', '7 天內', '去識別化保留', '不再保留你的 Email', '教練與管理者的帳號']) expect(t).toContain(k);
    expect(t).not.toContain('沒有「自助刪除帳號」');
    expect(t).toContain('備份');
  });

  it('教練會談與會後反思：蒐集的內容、只有該場會談的教練看得到、提醒信', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['教練會談與會後反思', '會後反思全文', '只有那場會談的教練看得到', '會後反思的通知與第 2 天提醒']) expect(t).toContain(k);
  });

  it('會談評分匿名彙總（2026-12-20.1）：教練只看到匿名彙總，具名內容只有平台管理員看得到', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['你對會談的 1–5 分與一句話回饋，教練只看到匿名彙總', '只有平台管理員看得到具名內容', '你對會談的分數與一句話回饋不在其內']) expect(t).toContain(k);
  });

  it('教練會談筆記（2026-12-20.2）：誰看得到、不在下載資料內、保存與刪除、權利行使窗口', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['教練會談筆記', '只有該班的教練與平台管理員看得到', '不會出現在你「下載我的資料」的檔案裡', '一對一會談的筆記，在你刪除帳號時會一併清除', '第七節「你的權利與行使方式」']) expect(t).toContain(k);
  });

  it('企業面談紀錄（2026-12-20.3）：只有管理員、不在下載檔內、隨作答保存與刪除、不給 AI 小幫手', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['面談紀錄（面談日期、面談筆記、下次焦點）', '只有平台管理員看得到，你看不到', '也不會用在 AI 小幫手或任何第三方服務', '作答被刪除（你刪除帳號，或保存期限到期）時一併刪除']) expect(t).toContain(k);
  });

  it('360° 匿名門檻：各類（含主管）達 3 位才單獨顯示、合計不足 3 位不顯示；微練習信只在開啟後寄', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['各類評分者（主管、同儕、部屬）同一類達 3 位才單獨顯示', '他評合計不足 3 位則整份他評都不顯示', '四週微練習']) expect(t).toContain(k);
  });

  it('提到瀏覽器儲存、登入 cookie、不使用廣告或第三方追蹤', () => {
    const t = textOf(PRIVACY_SECTIONS);
    for (const k of ['localStorage', '登入 cookie', '不使用廣告 cookie']) expect(t).toContain(k);
  });

  it('服務條款：結果性質（非診斷、不作為單一人事決策依據）與 AI 小幫手免責', () => {
    const t = textOf(TERMS_SECTIONS);
    expect(t).toContain('不是醫療、心理診斷');
    expect(t).toContain('唯一依據');
    expect(t).toContain('AI 小幫手的回答由 AI 模型產生');
  });
});

describe('LegalPage', () => {
  const renderPage = (kind, meta) => render(<MemoryRouter><LegalPage kind={kind} meta={meta} /></MemoryRouter>);

  it('草稿時顯示草稿標記，並把待填欄位用醒目標記呈現（不編造公司資訊）', () => {
    renderPage('privacy', { ...READY, status: 'draft', operatorName: '', contactEmail: '' });
    expect(screen.getByRole('note')).toHaveTextContent('草稿，尚待確認');
    expect(screen.getAllByText('【待填：經營者名稱】').length).toBeGreaterThan(0);
    expect(screen.getAllByText('【待填：聯絡信箱】').length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: '隱私權政策', level: 1 })).toBeInTheDocument();
  });

  it('草稿說明只講實際還缺的欄位：兩個都填了就不再說「還沒填」，但仍標示草稿', () => {
    renderPage('privacy', { ...READY, status: 'draft' });
    const note = screen.getByRole('note');
    expect(note).toHaveTextContent('草稿，尚待確認');
    expect(note).not.toHaveTextContent('還沒填');
    expect(screen.queryByText(/【待填/)).not.toBeInTheDocument();
  });

  it('只缺聯絡信箱時，說明裡點名缺的是聯絡信箱', () => {
    renderPage('privacy', { ...READY, status: 'draft', contactEmail: '' });
    expect(screen.getByRole('note')).toHaveTextContent('聯絡信箱還沒填');
    expect(screen.getByRole('note')).not.toHaveTextContent('經營者名稱還沒填');
  });

  it('填好並 published 後：沒有草稿標記，經營者與聯絡信箱出現在內文', () => {
    renderPage('privacy', READY);
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
    expect(screen.queryByText(/【待填/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/範例顧問股份有限公司/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/privacy@example\.com/).length).toBeGreaterThan(0);
    expect(screen.getByText(new RegExp(`版本 ${POLICY_VERSION}`))).toBeInTheDocument();
  });

  it('正式版（2026-12-20，法務已審閱）：POLICY_META 不再是暫定版；封存班級滿 1 年整筆刪除的規則有寫進保存期間', () => {
    expect(POLICY_META.provisional).toBe(false);
    const t = JSON.stringify(PRIVACY_SECTIONS);
    for (const k of ['封存的班級', '封存滿 1 年整筆刪除', '你的帳號與你自己設定的發展目標不受影響']) expect(t).toContain(k);
  });

  it('暫定版（provisional）：已生效但標示尚待法務審閱；不是草稿，也不影響同意閘門', () => {
    renderPage('privacy', { ...READY, provisional: true });
    expect(screen.getByRole('note')).toHaveTextContent('暫定版');
    expect(screen.queryByText('草稿，尚待確認')).not.toBeInTheDocument();
    expect(needsConsentGate({ consent: { version: '2020' } }, { ...READY, provisional: true })).toBe(true);
  });

  it('保存期限如實揭露異地加密備份（最長 180 天）', () => {
    expect(JSON.stringify(PRIVACY_SECTIONS)).toContain('異地加密副本最長 180 天');
  });

  it('每個章節都有標題與目錄連結；表格容器可用鍵盤捲動；粗體標記被轉成強調', () => {
    renderPage('privacy', READY);
    for (const s of PRIVACY_SECTIONS) {
      expect(screen.getByRole('heading', { name: s.title, level: 2 })).toBeInTheDocument();
      expect(screen.getAllByRole('link', { name: s.title }).length).toBeGreaterThan(0);
    }
    for (const region of screen.getAllByRole('region', { name: /說明表格/ })) expect(region).toHaveAttribute('tabindex', '0');
    expect(screen.queryByText(/\*\*/)).not.toBeInTheDocument();
    expect(screen.getAllByText('可辨識評分者的身分').some((el) => el.tagName === 'STRONG')).toBe(true);
  });

  it('服務條款頁有自己的標題與連回隱私權政策的連結', () => {
    renderPage('terms', READY);
    expect(screen.getByRole('heading', { name: '服務條款', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '另見《隱私權政策》' })).toHaveAttribute('href', '/privacy');
  });
});

describe('ConsentGate（既有用戶補同意）', () => {
  function renderGate(over = {}) {
    const auth = { user: { id: 'u1', name: '王小明' }, acceptPolicy: vi.fn().mockResolvedValue({}), logout: vi.fn(), ...over };
    render(<AuthContext.Provider value={auth}><ConsentGate /></AuthContext.Provider>);
    return auth;
  }

  it('顯示重點摘要與完整文件連結（另開分頁），按同意會呼叫 acceptPolicy', async () => {
    const auth = renderGate();
    expect(screen.getByText(/王小明，你好/)).toBeInTheDocument();
    expect(screen.getByText(/不含姓名與 Email/)).toBeInTheDocument();
    const privacy = screen.getByRole('link', { name: '閱讀完整隱私權政策' });
    expect(privacy).toHaveAttribute('target', '_blank');
    expect(privacy.getAttribute('rel')).toContain('noopener');
    fireEvent.click(screen.getByRole('button', { name: '我同意並繼續' }));
    await waitFor(() => expect(auth.acceptPolicy).toHaveBeenCalledTimes(1));
  });

  it('儲存失敗顯示錯誤，可以重試；不同意可以登出', async () => {
    const auth = renderGate({ acceptPolicy: vi.fn().mockRejectedValue(new Error('伺服器忙線')) });
    fireEvent.click(screen.getByRole('button', { name: '我同意並繼續' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('伺服器忙線');
    expect(screen.getByRole('button', { name: '我同意並繼續' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '不同意，登出' }));
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });
});

describe('註冊頁的同意勾選', () => {
  function renderLogin(props = {}) {
    const auth = { register: vi.fn().mockResolvedValue({}), login: vi.fn().mockResolvedValue({}) };
    render(<AuthContext.Provider value={auth}><LoginPage {...props} /></AuthContext.Provider>);
    fireEvent.click(screen.getByRole('tab', { name: '註冊' }));
    fireEvent.change(screen.getByPlaceholderText('你的姓名'), { target: { value: '小明' } });
    fireEvent.change(screen.getByPlaceholderText('you@example.com'), { target: { value: 'ming@x.co' } });
    fireEvent.change(screen.getByLabelText('密碼'), { target: { value: 'abcdef12' } });
    return auth;
  }

  it('沒勾選就送出：顯示原因、不呼叫註冊', () => {
    const auth = renderLogin();
    fireEvent.click(screen.getByRole('button', { name: /建立帳號/ }));
    expect(screen.getByRole('alert')).toHaveTextContent('請先勾選');
    expect(auth.register).not.toHaveBeenCalled();
  });

  it('勾選後送出 acceptPolicy: true；帶報到代碼時一併送出', async () => {
    const auth = renderLogin({ joinCode: 'ABCD2345' });
    fireEvent.click(screen.getByRole('checkbox', { name: /隱私權政策/ }));
    fireEvent.click(screen.getByRole('button', { name: /建立帳號/ }));
    await waitFor(() => expect(auth.register).toHaveBeenCalledWith(expect.objectContaining({ name: '小明', email: 'ming@x.co', acceptPolicy: true, joinCode: 'ABCD2345' })));
  });

  it('勾選框旁的兩個連結另開分頁；登入模式不顯示勾選框、登入不送 acceptPolicy', async () => {
    const auth = renderLogin();
    const label = screen.getByRole('checkbox', { name: /隱私權政策/ }).closest('label');
    for (const name of ['隱私權政策', '服務條款']) {
      const a = within(label).getByRole('link', { name });
      expect(a).toHaveAttribute('target', '_blank');
    }
    fireEvent.click(screen.getByRole('tab', { name: '登入' }));
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '登入帳號' }));
    await waitFor(() => expect(auth.login).toHaveBeenCalled());
    expect(auth.login.mock.calls[0][0]).not.toHaveProperty('acceptPolicy');
  });
});
