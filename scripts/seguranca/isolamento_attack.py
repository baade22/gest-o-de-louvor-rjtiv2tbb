import os,sys
import json,sqlite3
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
C,idmap=cols(); ids=json.load(open(WORK+'/ids.json')); made=json.load(open(WORK+'/made.json'))
db=sqlite3.connect(DB)
db.row_factory=sqlite3.Row
made['B']['church_members']=db.execute("select id from church_members where church_id=?",(ids['churches']['B'],)).fetchone()[0]
who=sys.argv[1]
tok=req('POST','/api/collections/users/auth-with-password',{'identity':who.lower()+'@x.test','password':'Senha-Forte-123'})[1]['token']
B_=ids['churches']['B']; A_=ids['churches']['A']
probs=[]
def snap(col,rid):
    r=db.execute(f'select * from "{col}" where id=?',(rid,)).fetchone()
    return dict(r) if r else None
for col in sorted(made['B']):
    rid=made['B'][col]
    if not rid: continue
    before=snap(col,rid)
    s,r=req('GET','/api/collections/%s/records?perPage=200&filter=%s'%(col,urllib.parse.quote("church_id='%s'"%B_)),None,tok)
    if s==200 and r.get('items'): probs.append((col,'LISTA',len(r['items'])))
    s,r=req('GET','/api/collections/%s/records?perPage=500'%col,None,tok)
    if s==200 and any(i.get('church_id')==B_ for i in r.get('items',[])): probs.append((col,'LISTA-SEM-FILTRO',''))
    s,r=req('GET','/api/collections/%s/records/%s'%(col,rid),None,tok)
    if s==200: probs.append((col,'VER',''))
    tf=[f['name'] for f in C[col]['fields'] if f['type'] in('text',) and not f.get('pattern') and f['name'] not in('id','church_id')]
    body={tf[0]:'HACK'} if tf else {}
    s,r=req('PATCH','/api/collections/%s/records/%s'%(col,rid),body,tok)
    after=snap(col,rid)
    if s==200 or (after and before and after!=before): probs.append((col,'ALTERAR',s))
    # mover para a minha igreja
    s,r=req('PATCH','/api/collections/%s/records/%s'%(col,rid),{'church_id':A_},tok)
    after=snap(col,rid)
    if s==200 or (after and after.get('church_id')!=B_): probs.append((col,'MOVER',s))
    cnt=db.execute(f'select count(*) from "{col}" where church_id=?',(B_,)).fetchone()[0]
    s,r=req('POST','/api/collections/%s/records'%col,{'church_id':B_, **body},tok)
    cnt2=db.execute(f'select count(*) from "{col}" where church_id=?',(B_,)).fetchone()[0]
    if s==200 or cnt2>cnt: probs.append((col,'CRIAR-NA-OUTRA',s))
    s,r=req('DELETE','/api/collections/%s/records/%s'%(col,rid),None,tok)
    if s in(200,204) or not snap(col,rid): probs.append((col,'APAGAR',s))
# coleções sem church_id
for col in ['churches','users']:
    s,r=req('GET','/api/collections/%s/records?perPage=200'%col,None,tok)
    others=[i for i in r.get('items',[]) if i.get('id') not in (A_, ids['users'].get(who))]
    if others: probs.append((col,'LISTA',[(i.get('name'),i.get('doc_cnpj'),i.get('email')) for i in others][:3]))
    s,r=req('PATCH','/api/collections/churches/records/'+B_,{'name':'HACK'},tok) if col=='churches' else req('PATCH','/api/collections/users/records/'+ids['users']['masterB'],{'name':'HACK'},tok)
    if s==200: probs.append((col,'ALTERAR',s))
print(who,'testou',len(made['B'])+2,'coleções; problemas:',len(probs))
for p in probs: print('  ',p)
