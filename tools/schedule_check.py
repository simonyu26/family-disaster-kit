#!/usr/bin/env python3
"""行程檢查（工程顧問）：找出「排了發布日期、但還沒開 PR」的工項。

用法：python3 -I schedule_check.py /mnt/project-files/progress.md [天數，預設 2]
規則：progress.md 的 ② 待開工表格裡，「預估期程」寫了 M/D 日期、且在今天起 N 天內（含已過期）的列，
代表到期了卻還沒開 PR（開了 PR 的工項會移到 ① 區）。另外列出 ① 區預計發布日已過、狀態還沒寫「合併」的列。
只讀檔，不寫入。
"""
import re, sys, datetime

path = sys.argv[1] if len(sys.argv) > 1 else '/mnt/project-files/progress.md'
days = int(sys.argv[2]) if len(sys.argv) > 2 else 2
tz = datetime.timezone(datetime.timedelta(hours=8))
today = datetime.datetime.now(tz).date()
limit = today + datetime.timedelta(days=days)

def first_date(text):
    m = re.search(r'(\d{1,2})/(\d{1,2})', text)
    if not m:
        return None
    mo, d = int(m.group(1)), int(m.group(2))
    y = today.year
    dt = datetime.date(y, mo, d)
    if (today - dt).days > 180:  # 跨年
        dt = datetime.date(y + 1, mo, d)
    return dt

section = ''
header = []
due_no_pr, overdue_pr = [], []
for line in open(path, encoding='utf-8'):
    s = line.strip()
    if s.startswith('## '):
        section = s
        header = []
        continue
    if not s.startswith('|') or set(s) <= set('|-: '):
        continue
    cells = [c.strip() for c in s.strip('|').split('|')]
    if '工項' in cells and ('預估期程' in cells or '預計發布' in cells):
        header = cells
        continue
    if not header or len(cells) != len(header):
        continue
    row = dict(zip(header, cells))
    if section.startswith('## ②') and '預估期程' in row:
        dt = first_date(row['預估期程'])
        if dt and dt <= limit:
            due_no_pr.append((dt, row.get('#', ''), row['工項'][:40], row['預估期程']))
    elif section.startswith('## ①') and '預計發布' in row:
        dt = first_date(row['預計發布'])
        if dt and dt < today and '合併' not in row.get('狀態', ''):
            overdue_pr.append((dt, row.get('#', ''), row['工項'][:40], row['預計發布']))

print(f'檢查日 {today}（台北），範圍到 {limit}')
print('【排了日期但還沒開 PR】' if due_no_pr else '【排了日期但還沒開 PR】無')
for dt, n, name, when in sorted(due_no_pr):
    flag = '已過期' if dt < today else ('明天' if dt == today + datetime.timedelta(days=1) else ('今天' if dt == today else ''))
    print(f'- {when}｜② #{n} {name} {flag}')
print('【預計發布日已過、狀態未寫合併】' if overdue_pr else '【預計發布日已過、狀態未寫合併】無')
for dt, n, name, when in sorted(overdue_pr):
    print(f'- {when}｜{n} {name}')
