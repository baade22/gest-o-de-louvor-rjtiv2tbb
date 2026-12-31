# Dentro da igreja A: cada perfil restrito chama todas as rotas com ids da própria igreja.
# Lista o que leu (textos SEGREDO-A-<coleção>) e o que mudou; confira se o perfil tem a chave.
import os,sys
import json,sqlite3,hashlib,re
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
ids=json.load(open(WORK+'/ids.json')); made=json.load(open(WORK+'/made.json'))
db=sqlite3.connect(DB)
B_=ids['churches']['A']  # alvo: a própria igreja A
mB=made['A']
perms=ids.get('perfis',{}).get(sys.argv[1],[])
def bstate():
    h={}
    for (n,) in db.execute("select name from _collections where system=0 and fields like '%\"church_id\"%'"):
        rows=db.execute(f'select * from "{n}" where church_id=? order by id',(B_,)).fetchall()
        h[n]=hashlib.md5(repr(rows).encode()).hexdigest()
    h['churches']=hashlib.md5(repr(db.execute('select * from churches where id=?',(B_,)).fetchall()).encode()).hexdigest()
    return h
who=sys.argv[1]
tok=req('POST','/api/collections/users/auth-with-password',{'identity':who.lower()+'@x.test','password':'Senha-Forte-123'})[1]['token']
keys={'church_id':B_,'churchId':B_,'id':None,'person_id':mB.get('people'),'people_id':mB.get('people'),'event_id':mB.get('events'),'church_event_id':mB.get('church_events'),
 'transaction_id':mB.get('fin_transactions'),'bill_id':mB.get('fin_bills'),'account_id':mB.get('fin_accounts'),'campaign_id':mB.get('fin_campaigns'),'member_id':mB.get('church_members'),
 'user_id':ids['users']['masterA'],'agent_id':mB.get('holyrics_agents') or mB.get('saas_holyrics_agents'),'task_id':mB.get('tasks') or mB.get('event_tasks'),'assembly_id':mB.get('assemblies'),
 'card_id':mB.get('fin_cards'),'receipt_id':mB.get('fin_receipts'),'line_id':mB.get('fin_bank_lines'),'category_id':mB.get('fin_categories'),'connection_id':mB.get('fin_bank_connections'),
 'media_id':mB.get('media_assets'),'song_id':mB.get('songs'),'invitation_id':mB.get('invitations'),'list_id':mB.get('whatsapp_lists'),'campaign':mB.get('whatsapp_campaigns'),
 'keep_id':mB.get('people'),'merge_id':mB.get('people'),'source_id':mB.get('people'),'target_id':mB.get('people'),'ids':[v for v in mB.values() if v][:5],'month':'2026-11','name':'HACK','phone':'81999999999','email':'hack@x.test','password':'Senha-Forte-123'}
routes=[l.strip().split(', ') for l in open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'routes.txt')) if l.strip()]
findings=[]
before=bstate()
for meth,path in routes:
    if '/public/' in path or path.startswith('/backend/v1/agent/') or 'inbound' in path or 'whatsapp/media' in path: continue
    cands=[None]
    if '{' in path: cands=[v for v in mB.values() if v][:40]
    for cid in cands:
        p=re.sub(r'\{[^}]+\}',cid or 'x',path)
        p=p.replace('{action}','list')
        body=dict(keys); body['id']=cid or mB.get('people')
        if meth=='GET':
            q='&'.join('%s=%s'%(k,urllib.parse.quote(str(v))) for k,v in body.items() if isinstance(v,str))
            s,r=req('GET',p+'?'+q,None,tok,raw=True)
        else:
            s,r=req(meth,p,body,tok,raw=True)
        txt=r if isinstance(r,(bytes,bytearray)) else json.dumps(r).encode()
        leak=sorted(set(m.decode() for m in re.findall(rb'SEGREDO-A-([a-z_]+)',txt)))
        if leak: findings.append((meth,path,cid,s,'LEU '+','.join(leak),''))
        now=bstate()
        ch=[k for k in now if now[k]!=before.get(k)]
        if ch: findings.append((meth,path,cid,s,'MUDOU: '+','.join(ch),txt[:160].decode('utf8','replace'))); before=now
        if leak and cands!=[None]: break
print(who,perms,'rotas testadas:',len(routes),'achados:',len(findings))
for f in findings: print('  ',f)
