#!/usr/bin/env python3
"""把 docs/企業AI成熟度評測題庫_v1.xlsx 轉成伺服器用的 seed（server/src/lib/companyMaturitySeed.js）。

用法：python3 scripts/build-company-maturity-seed.py
題目、選項、說明文字一律逐字取自 Excel；等級切點、燈號門檻等「可調設定」也由 Excel 的數字帶入，
上線後由管理後台調整（存資料庫，不需重新部署）。這支腳本只在題庫改版時才需要重跑。
"""
import json, re, sys
import openpyxl

SRC = 'docs/企業AI成熟度評測題庫_v1.xlsx'
OUT = 'server/src/lib/companyMaturitySeed.js'
wb = openpyxl.load_workbook(SRC)


def rows(name):
    return [r for r in wb[name].iter_rows(values_only=True)]


def s(v):
    return '' if v is None else str(v).strip()


# ---- 完整版／起步版題庫 ----
TAG = {'組織': 'organization', '資源': 'resource', '風險': 'risk', '': None}
DIM_ID_FULL = {'策略與領導': 'A', '場景與流程': 'B', '人才與能力': 'C', '績效與制度': 'D', '資料與工具': 'E', '治理與風險': 'F'}
DIM_ID_STARTER = {'痛點與目標': 'S-goal', '態度與人': 'S-people', '工作基礎': 'S-base', '安全與資源': 'S-safe'}

full_items = []
for r in rows('完整版題庫')[1:]:
    if not re.fullmatch(r'[A-F]\d', s(r[0])):
        continue
    hint = s(r[6])
    full_items.append({
        'id': s(r[0]), 'version': 'full', 'dimension': DIM_ID_FULL[s(r[1])], 'text': s(r[2]),
        'reverse': s(r[3]) == 'R', 'tolerance': TAG[s(r[4])],
        'pair': s(r[5]) or None, 'note': hint or None,
    })

starter_items = []
for r in rows('起步版題庫')[1:]:
    if not re.fullmatch(r'S\d+', s(r[0])):
        continue
    starter_items.append({
        'id': s(r[0]), 'version': 'starter', 'dimension': DIM_ID_STARTER[s(r[1])], 'text': s(r[2]),
        'reverse': s(r[3]) == 'R', 'tolerance': TAG[s(r[4])], 'pair': None, 'note': s(r[5]) or None,
    })
sx_row = [r for r in rows('起步版題庫') if s(r[0]) == 'SX'][0]
SX = {'id': 'SX', 'text': s(sx_row[2]), 'options': ['有', '沒有', '不確定'], 'note': s(sx_row[5])}

# 題目提示（術語小字）：備註欄的「提示：」開頭才是給作答者看的；其餘（如「試填超時優先刪此題」）是內部備註。
TERM_KEYS = {'知識庫': '術語提示：知識庫', 'AI 基本法': '術語提示：AI 基本法', '影子 AI': '術語提示：影子 AI'}
copy_rows = {s(r[0]): s(r[1]) for r in rows('填答者文案')[1:] if s(r[0])}
hints_by_item = {'B4': '知識庫', 'F4': 'AI 基本法'}
for it in full_items:
    t = hints_by_item.get(it['id'])
    it['hintTerm'] = t
    it['hint'] = copy_rows[TERM_KEYS[t]] if t else None
    it.pop('note', None)
for it in starter_items:
    it.pop('note', None); it['hintTerm'] = None; it['hint'] = None

# ---- 分流與基本資料 ----
g1 = {'id': 'G1', 'text': '', 'options': []}
p1 = p2 = None
for r in rows('分流與基本資料')[1:]:
    if s(r[0]) == 'G1':
        if s(r[2]):
            g1['text'] = s(r[2])
        g1['options'].append({'label': s(r[3]), 'goes': 'starter' if s(r[4]) == '起步版' else 'full'})
    elif s(r[0]) == 'P1':
        p1 = {'id': 'P1', 'text': s(r[2]), 'options': s(r[3]).split('／')}
    elif s(r[0]) == 'P2':
        p2 = {'id': 'P2', 'text': s(r[2]), 'options': s(r[3]).split('／')}

# ---- 需求與期待 ----
needs = {}
for r in rows('需求與期待')[1:]:
    qid = s(r[0])
    if not qid:
        continue
    needs[qid] = {'id': qid, 'text': s(r[1]), 'form': s(r[2]), 'optionsRaw': s(r[3]), 'required': s(r[4]) == '是', 'purpose': s(r[5])}
def opts(q):
    return needs[q]['optionsRaw'].split('／')
N = {
    'N1': {'id': 'N1', 'text': needs['N1']['text'], 'type': 'multi', 'max': 3, 'required': True, 'options': opts('N1')},
    'N2': {'id': 'N2', 'text': needs['N2']['text'], 'type': 'multi', 'max': 2, 'required': True, 'options': opts('N2')},
    'N3': {'id': 'N3', 'text': needs['N3']['text'], 'type': 'multi', 'max': 2, 'required': True, 'options': opts('N3')},
    'N4a': {'id': 'N4a', 'text': needs['N4a']['text'], 'type': 'single', 'required': True, 'options': opts('N4a')},
    'N4b': {'id': 'N4b', 'text': needs['N4b']['text'], 'type': 'single', 'required': True, 'options': [re.sub(r'\(\d\)$', '', o).replace('(不計入)', '') for o in opts('N4b')]},
    'N5': {'id': 'N5', 'text': needs['N5']['text'], 'type': 'text', 'required': False, 'maxLength': 300},
    'N6': {'id': 'N6', 'text': needs['N6']['text'], 'type': 'checkbox', 'required': False, 'options': opts('N6')},
}
# N4b 換算分取自括號
budget = {}
for o in opts('N4b'):
    m = re.fullmatch(r'(.+?)\((\d)\)', o)
    if m:
        budget[m.group(1)] = int(m.group(2))
assert N['N4b']['options'][-1].startswith('不想回答'), N['N4b']['options']
N['N4b']['options'][-1] = '不想回答'

# ---- 等級（由 Excel 的數字帶入）----
FULL_LEVELS = [
    {'id': 'watch', 'label': 'AI 觀望期', 'min': 24, 'max': 47},
    {'id': 'trial', 'label': 'AI 試用探索期', 'min': 48, 'max': 71},
    {'id': 'integrate', 'label': 'AI 流程整合期', 'min': 72, 'max': 95},
    {'id': 'evolve', 'label': 'AI 組織進化期', 'min': 96, 'max': 120},
]
STARTER_LEVELS = [
    {'id': 'base', 'label': '先打底', 'min': 12, 'max': 29},
    {'id': 'start', 'label': '可以起步', 'min': 30, 'max': 44},
    {'id': 'ready', 'label': '條件具備', 'min': 45, 'max': 60},
]
sc = rows('計分與等級')
desc_full = [s(r[4]) for r in sc if s(r[0]) in ('AI 觀望期', 'AI 試用探索期', 'AI 流程整合期', 'AI 組織進化期')]
desc_starter = [s(r[4]) for r in sc if s(r[0]) in ('先打底', '可以起步', '條件具備')]
assert len(desc_full) == 4 and len(desc_starter) == 3
for l, d in zip(FULL_LEVELS, desc_full):
    l['desc'] = d
for l, d in zip(STARTER_LEVELS, desc_starter):
    l['desc'] = d

# ---- 追問規則（條件以資料表示，由固定的判斷函式執行）----
F2 = '資安與機密外洩'; F3 = 'AI 出錯誰負責'; C6 = '員工不會用或抗拒'; D7 = '省時間少加班'; N11 = '不知道從哪開始'
RULES = [
    {'priority': 1, 'all': [{'type': 'flag'}]},
    {'priority': 2, 'all': [{'type': 'dimAvgBelow', 'dim': 'F'}, {'type': 'n3Includes', 'value': F2}]},
    {'priority': 3, 'all': [{'type': 'dimAvgBelow', 'dim': 'F'}, {'type': 'n3Includes', 'value': F3}]},
    {'priority': 4, 'all': [{'type': 'dimAvgBelow', 'dim': 'A'}, {'type': 'n4bIs', 'value': '未編列'}]},
    {'priority': 5, 'all': [{'type': 'itemAtMost', 'id': 'A1', 'value': 2}]},
    {'priority': 6, 'all': [{'type': 'dimAvgBelow', 'dim': 'C'}, {'type': 'n3Includes', 'value': C6}]},
    {'priority': 7, 'all': [{'type': 'dimAvgBelow', 'dim': 'D'}, {'type': 'n2Includes', 'value': D7}]},
    {'priority': 8, 'all': [{'type': 'dimAvgBelow', 'dim': 'B'}, {'type': 'n1Any'}]},
    {'priority': 9, 'all': [{'type': 'dimAvgBelow', 'dim': 'E'}, {'type': 'n1IncludesAny', 'values': ['業務報價與開發', '財務會計與報表']}]},
    {'priority': 10, 'all': [{'type': 'n4aIs', 'value': '3 個月'}, {'type': 'lightIs', 'tolerance': 'resource', 'light': 'red'}]},
    {'priority': 11, 'any': [{'type': 'n3Includes', 'value': N11}, {'type': 'starter'}]},
    {'priority': 12, 'all': [{'type': 'n5Filled'}]},
]
fr = [r for r in rows('面談追問規則')[1:] if re.fullmatch(r'\d+', s(r[0]))]
assert len(fr) == len(RULES) == 12
for rule, r in zip(RULES, fr):
    assert int(s(r[0])) == rule['priority']
    rule['id'] = f"R{rule['priority']}"
    rule['condition'] = s(r[1])
    rule['ask'] = s(r[2])
    rule['tone'] = s(r[3])
RULES[7]['ask'] = RULES[7]['ask']  # 規則 8 的「N1 第一順位」由預備單帶入實際內容

# ---- 說明（受測者版／管理者版）----
ex = {s(r[0]): s(r[1]) for r in rows('說明')[3:] if s(r[0])}
LEARNER_KEYS = [('【受測者版】這份評測是什麼', '這份評測是什麼'), ('評測目的', '評測目的'), ('誰來填、怎麼填', '誰來填、怎麼填'), ('評測架構', '評測架構'),
                ('六大構面', '六大構面'), ('四個階段', '四個階段'), ('設計依據', '設計依據'), ('你會拿到什麼', '你會拿到什麼'), ('資料如何使用', '資料如何使用')]
ADMIN_KEYS = [('【管理者版】設計邏輯', '設計邏輯'), ('計分', '計分'), ('承受度（不加題）', '承受度（不加題）'), ('一致性檢查', '一致性檢查'), ('時間預估', '時間預估'), ('限制與提醒', '限制與提醒')]
learner_guide = [{'title': t, 'body': ex[k]} for k, t in LEARNER_KEYS]
admin_guide = [{'title': t, 'body': ex[k]} for k, t in ADMIN_KEYS]
dim_defs = []
for part in ex['六大構面'].split('｜'):
    m = re.fullmatch(r'([A-F]) (.+?)：(.+)', part.strip())
    dim_defs.append({'id': m.group(1), 'name': m.group(2), 'desc': m.group(3)})
dims_full = [{'id': d['id'], 'name': d['name'], 'desc': d['desc']} for d in dim_defs]
dims_starter = [{'id': i, 'name': n} for n, i in DIM_ID_STARTER.items()]

# ---- 填答者文案 ----
c = copy_rows
COPY = {
    'title': c['入口頁標題'], 'subtitle': c['入口頁副標'], 'reminder': c['作答提醒'], 'lowScoreNote': c['低分安慰語'],
    'starterEntry': c['起步版入口'], 'n5Reminder': c['N5 提醒'], 'n6Explain': c['N6 說明'], 'footer': c['結果頁頁尾'],
    'terms': {'知識庫': c['術語提示：知識庫'], 'AI 基本法': c['術語提示：AI 基本法'], '影子 AI': c['術語提示：影子 AI']},
}

# ---- 承受度、一致性、燈號、預算 ----
tol = {s(r[0]): r for r in rows('承受度對照') if s(r[0])}
SETTINGS = {
    'full': {'levels': FULL_LEVELS},
    'starter': {'levels': STARTER_LEVELS, 'stage': 'AI 觀望期'},
    'dimensionBands': [{'min': 1.0, 'label': '起步'}, {'min': 2.5, 'label': '摸索中'}, {'min': 3.5, 'label': '成形'}, {'min': 4.3, 'label': '領先'}],
    'lights': {'redBelow': 2.5, 'greenFrom': 3.5},
    'budgetScores': budget,
    'consistencyGap': 3,
    'weakDimensionBelow': 2.5,
    'followUpLimit': 6,
    'rules': [{k: v for k, v in r.items() if k in ('id', 'priority', 'all', 'any', 'ask', 'condition', 'tone')} for r in RULES],
}
TOLERANCE_LABELS = {'resource': '資源承受度', 'organization': '組織承受度', 'risk': '風險承受度'}
TOLERANCE_NOTES = {k: s(tol[v][3]) for k, v in (('resource', '資源承受度'), ('organization', '組織承受度'), ('risk', '風險承受度'))}

seed = {
    'items': {'full': full_items, 'starter': starter_items},
    'dimensions': {'full': dims_full, 'starter': dims_starter},
    'sx': SX, 'g1': g1, 'p1': p1, 'p2': p2, 'needs': N,
    'copy': COPY, 'learnerGuide': learner_guide, 'adminGuide': admin_guide,
    'toleranceLabels': TOLERANCE_LABELS, 'toleranceNotes': TOLERANCE_NOTES,
    'settings': SETTINGS,
}
js = ('// 由 scripts/build-company-maturity-seed.py 從 docs/企業AI成熟度評測題庫_v1.xlsx 產生，請勿手改。\n'
      '// 題庫文字以 Excel 為準；等級切點等可調設定的「預設值」在 settings，上線後以資料庫裡的設定為準。\n'
      'export const COMPANY_MATURITY_SEED = ' + json.dumps(seed, ensure_ascii=False, indent=2) + ';\n')
open(OUT, 'w').write(js)
print('wrote', OUT, len(js), 'bytes; full', len(full_items), 'starter', len(starter_items))
