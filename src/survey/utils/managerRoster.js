/** 貼上的名單：每行「學員姓名, 學員 Email, 主管姓名, 主管 Email」（逗號或 Tab；可直接從 Excel 貼上）。第一列是標題就略過。 */
export function parseManagerRoster(text) {
  return String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .map((l) => l.split(/[,，\t]/).map((p) => p.trim().replace(/^"|"$/g, '')))
    .filter((p, i) => !(i === 0 && !p.some((x) => x.includes('@'))))
    .map(([learnerName = '', learnerEmail = '', managerName = '', managerEmail = '']) => ({ learnerName, learnerEmail, managerName, managerEmail }));
}
