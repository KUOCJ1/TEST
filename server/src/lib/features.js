// 還沒對外開放的功能開關（預設關閉）。關閉時：API 一律 404、畫面不出現、不蒐集任何資料。
const on = (v) => ['true', '1'].includes(String(v ?? '').trim().toLowerCase());
export const FEATURES = { coachPrep: 'COACH_PREP_ENABLED', manager: 'MANAGER_ROLE_ENABLED', engagement: 'ENGAGEMENT_ENABLED', wpv: 'WPV_ENABLED', psysafe: 'PSYSAFE_ENABLED', clientPm: 'CLIENT_PM_ENABLED', clientPmManage: 'CLIENT_PM_MANAGE_ENABLED' };
export const featureOn = (name, env = process.env) => on(env[FEATURES[name]]) && (name !== 'clientPmManage' || on(env.CLIENT_PM_ENABLED)); // 窗口的名單與報告要窗口功能先開
/** 放在該功能所有路由最前面：關閉時回 404，和「沒有這個端點」一樣。 */
export const requireFeature = (name) => (_req, res, next) => (featureOn(name) ? next() : res.status(404).json({ error: '找不到這個功能' }));
export const publicFeatures = () => Object.fromEntries(Object.keys(FEATURES).map((k) => [k, featureOn(k)]));
