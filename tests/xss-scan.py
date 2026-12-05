# XSS 審查清單（② #3）：列出 HTML 樣板裡沒有包 escapeHtml(／Number( 的 ${…}
# 用法：python3 xss-scan.py index.html
import re,sys
src=open(sys.argv[1],encoding='utf-8').read()
lines=src.split('\n')
SAFE=re.compile(r'^\s*(escapeHtml\(|Number\(|Math\.(round|max|min|floor)\(|\w+\.toFixed\(|\(?\s*\w+\s*/\s*1000\s*\)?\.toFixed)')
# 找出每個反引號樣板的範圍
out=[]
i=0;n=len(src);line=1
in_tpl=False;start=0;depth=0
# 簡化：逐一找 ${ ，往前看所在反引號樣板是否含有 '<'
for m in re.finditer(r'\$\{',src):
    pos=m.start()
    # 找出所在樣板的開頭反引號
    bt=src.rfind('`',0,pos)
    end=src.find('`',pos)
    tpl=src[bt:end]
    if '<' not in tpl: continue
    # 取出 ${ 內的運算式（處理巢狀大括號）
    j=pos+2;d=1
    while j<n and d:
        if src[j]=='{':d+=1
        elif src[j]=='}':d-=1
        j+=1
    expr=src[pos+2:j-1]
    if SAFE.match(expr): continue
    ln=src.count('\n',0,pos)+1
    out.append((ln,expr.strip().replace('\n',' ')[:90]))
for ln,e in out: print(f'{ln}: ${{{e}}}')
print(f'共 {len(out)} 處待確認',file=sys.stderr)
