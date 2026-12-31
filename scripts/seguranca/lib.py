import os
WORK=os.environ.get('XT_WORK','/tmp/xtest-work'); os.makedirs(WORK,exist_ok=True)
DB=os.environ.get('XT_DB','/tmp/xt/data/data.db')
import json,urllib.request,urllib.parse,sqlite3,random,string
B=os.environ.get('XT_URL','http://127.0.0.1:8098')
def req(m,p,body=None,tok=None,raw=False):
    h={'Content-Type':'application/json'}
    if tok: h['Authorization']=tok
    r=urllib.request.Request(B+p,data=json.dumps(body).encode() if body is not None else None,headers=h,method=m)
    try:
        with urllib.request.urlopen(r,timeout=30) as x:
            d=x.read(); return x.status,(d if raw else json.loads(d or b'{}'))
    except urllib.error.HTTPError as e:
        d=e.read()
        try: return e.code,json.loads(d or b'{}')
        except Exception: return e.code,{'raw':d[:200].decode('utf8','replace')}
def su():
    return req('POST','/api/collections/_superusers/auth-with-password',{'identity':'rt@example.com','password':'RedTeam-Local-123'})[1]['token']
def cols():
    c=sqlite3.connect(DB)
    out={}
    for n,t,lr,vr,cr,ur,dr,f in c.execute("select name,type,listRule,viewRule,createRule,updateRule,deleteRule,fields from _collections where system=0"):
        out[n]=dict(type=t,list=lr,view=vr,create=cr,update=ur,delete=dr,fields=json.loads(f))
    idmap={r[0]:r[1] for r in c.execute('select id,name from _collections')}
    return out,idmap
