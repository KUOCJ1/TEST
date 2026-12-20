import fs from 'node:fs';
import path from 'node:path';

// 備份狀態（D1 管理員工作台）。deploy/backup.sh 每次跑完會把結果寫成一個小 JSON（不含任何資料庫內容）：
//   { lastBackupAt, lastBackupFile（只有檔名）, localCount, offsite: 'ok' | 'failed' | 'not_configured', offsiteAt }
// 放在資料庫同一個資料夾（服務帳號讀得到；備份目錄本身是 700，服務讀不到所以不能直接看）。
// 找不到檔案＝部署新版後還沒跑過備份，工作台顯示「尚無紀錄」而不是誤報失敗。
export const BACKUP_STALE_HOURS = 26;

export function backupStatusPath() {
  if (process.env.BACKUP_STATUS_FILE) return process.env.BACKUP_STATUS_FILE;
  const dbPath = process.env.DB_PATH;
  return dbPath ? path.join(path.dirname(dbPath), 'backup-status.json') : null;
}

export function readBackupStatus(now = Date.now()) {
  const file = backupStatusPath();
  if (!file) return { known: false, reason: 'no_path' };
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return { known: false, reason: 'no_file' }; }
  const at = Date.parse(raw.lastBackupAt ?? '');
  if (!Number.isFinite(at)) return { known: false, reason: 'bad_file' };
  const ageHours = Math.floor((now - at) / 3600000);
  return {
    known: true,
    lastBackupAt: new Date(at).toISOString(),
    lastBackupFile: typeof raw.lastBackupFile === 'string' ? path.basename(raw.lastBackupFile) : null,
    localCount: Number.isInteger(raw.localCount) ? raw.localCount : null,
    ageHours,
    stale: ageHours > BACKUP_STALE_HOURS,
    offsite: ['ok', 'failed', 'not_configured'].includes(raw.offsite) ? raw.offsite : 'unknown',
    offsiteAt: raw.offsiteAt ?? null,
  };
}
