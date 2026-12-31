# Dentro da igreja A: cada perfil restrito tenta listar, ver, alterar, criar e apagar em todas as
# coleções. Compara com as chaves que a regra da coleção pede. "A MAIS" = conseguiu sem ter a chave.
import os,sys,re,copy
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
C,idmap=cols(); ids=json.load(open(WORK+'/ids.json')); made=json.load(open(WORK+'/made.json'))
db=sqlite3.connect(DB); db.row_factory=sqlite3.Row
A_=ids['churches']['A']
# só no banco de teste: índices únicos atrapalham as cópias
for (n,sq) in db.execute("select name,sql from sqlite_master where type='index' and sql like 'CREATE UNIQUE%' and tbl_name not like '\\_%' escape '\\'").fetchall(): db.execute(f'drop index "{n}"')
db.commit()
def keys_of(rule): return re.findall(r'"([a-z_]+\.[a-z_.]*)',rule or '')
def expect(rule,perms):
    if rule is None: return False,'fechada'
    ks=keys_of(rule)
    if not ks: return True,'qualquer membro' if rule else 'aberta'
    return any(p==k or (k.endswith('.') and p.startswith(k)) for k in ks for p in perms),'chaves'
def clone(col,rid):
    r=db.execute(f'select * from "{col}" where id=?',(rid,)).fetchone()
    if not r: return None
    d=dict(r); d['id']=('cl'+''.join(random.choice(string.ascii_lowercase+string.digits) for _ in range(13)))
    for k in d:
        if isinstance(d[k],str) and k in ('slug','key','public_key','email','token','code','token_hash','code_hash'): d[k]=d[k]+'x' if k!='email' else 'c'+d[k]
    q=','.join('"%s"'%k for k in d); db.execute(f'insert into "{col}" ({q}) values ({",".join("?"*len(d))})',list(d.values())); db.commit()
    return d['id']
def snap(col,rid):
    r=db.execute(f'select * from "{col}" where id=?',(rid,)).fetchone(); return dict(r) if r else None
who=sys.argv[1]; perms=ids['perfis'][who]
tok=req('POST','/api/collections/users/auth-with-password',{'identity':who.lower()+'@x.test','password':'Senha-Forte-123'})[1]['token']
amais=[];amenos=[];membro=[]
for col in sorted(made['A']):
    rid=made['A'][col]
    if not rid or col not in C: continue
    R=C[col]
    res={}
    s,r=req('GET','/api/collections/%s/records?perPage=500'%col,None,tok)
    res['list']=s==200 and any(i.get('id')==rid for i in r.get('items',[]))
    s,r=req('GET','/api/collections/%s/records/%s'%(col,rid),None,tok); res['view']=s==200
    c=clone(col,rid)
    tf=[f['name'] for f in R['fields'] if f['type']=='text' and not f.get('pattern') and f['name'] not in('id','church_id')]
    body={tf[0]:'HACK'} if tf else {}
    b4=snap(col,c); s,r=req('PATCH','/api/collections/%s/records/%s'%(col,c),body,tok); res['update']=s==200 or snap(col,c)!=b4
    n0=db.execute(f'select count(*) from "{col}" where church_id=?',(A_,)).fetchone()[0]
    full=dict(snap(col,rid)); 
    for k in ('id','created','updated'): full.pop(k,None)
    for k,v in list(full.items()):
        if isinstance(v,str) and v[:1] in '[{':
            try: full[k]=json.loads(v)
            except Exception: pass
    if tf: full[tf[0]]='HACK-NOVO'
    for k in ('slug','key','public_key','email'):
        if isinstance(full.get(k),str): full[k]=full[k]+'n'
    s,r=req('POST','/api/collections/%s/records'%col,full,tok)
    res['create']=s==200 or db.execute(f'select count(*) from "{col}" where church_id=?',(A_,)).fetchone()[0]>n0
    s,r=req('DELETE','/api/collections/%s/records/%s'%(col,c),None,tok); res['delete']=s in(200,204) or not snap(col,c)
    for op in ('list','view','update','create','delete'):
        e,why=expect(R[op],perms)
        if res[op] and not e: amais.append((col,op,R[op][:90] if R[op] else None))
        elif res[op] and why in('qualquer membro','aberta'): membro.append((col,op))
        elif e and not res[op] and why=='chaves': amenos.append((col,op))
print(who,perms)
print(' A MAIS (conseguiu sem a chave):',len(amais))
for x in amais: print('   ',x)
print(' liberado a qualquer membro (conferir à mão):',sorted(set(membro)))
print(' a menos (tem a chave e não conseguiu; pode ser validação):',amenos)
