import os,sys
import json,random,string
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
T=su(); C,idmap=cols(); ids=json.load(open(WORK+'/ids.json'))
made=json.load(open(WORK+'/made.json')) if len(sys.argv)>1 else {'A':{},'B':{}}
def val(f,k,col):
    t=f['type']; n=f['name']
    if n=='church_id': return ids['churches'][k]
    if t in('text','editor'):
        if f.get('pattern'):
            P={'public_key':'Chave'+k+'abcdefghijklmnopq','key':'Chave'+k+'abcdefghijklmnopq','last4':'1234','month':'2026-11','slug':'pagina-'+k.lower(),'color':''}
            return P.get(n)
        mn=f.get('min') or 0; return ('SEGREDO-'+k+'-'+col+'-'+n)[:max(f.get('max') or 60,mn)] if (f.get('max') or 999)>=8 else 'x'*max(mn,1)
    if t=='email': return 'p%s@%s.test'%(random.randint(1,1000000),k.lower())
    if t=='url': return 'https://example.com/'+k
    if t=='number': return max(f.get('min') or 1,1)
    if t=='bool': return n in ('is_active','active','enabled','is_public')
    if t=='date': return '2026-12-01 10:00:00.000Z'
    if t=='select': return (f.get('values') or [''])[0] if (f.get('maxSelect') or 1)<=1 else [(f.get('values') or [''])[0]]
    if t=='json': return {'k':'SEGREDO-'+k}
    if t=='relation':
        tgt=idmap.get(f['collectionId'])
        if tgt=='users': rid=ids['users']['master'+k]
        elif tgt=='churches': rid=ids['churches'][k]
        else: rid=made[k].get(tgt)
        if not rid: return 'MISSING'
        return rid if (f.get('maxSelect') or 1)<=1 else [rid]
    if t=='file': return None
    if t=='geoPoint': return {'lon':0,'lat':0}
    return None
pending=[n for n in C if any(x['name']=='church_id' for x in C[n]['fields']) and n!='church_members']
for rnd in range(6):
    left=[]
    for col in pending:
        for k in 'AB':
            if col in made[k]: continue
            body={}; skip=False
            for f in C[col]['fields']:
                if f.get('system') or f['type'] in('autodate','password') or f['name']=='id': continue
                v=val(f,k,col)
                if v=='MISSING':
                    if f.get('required'): skip=True
                    continue
                if v is not None: body[f['name']]=v
            if skip: left.append(col); continue
            s,r=req('POST','/api/collections/%s/records'%col,body,T)
            if s==200: made[k][col]=r['id']
            else:
                left.append(col)
                if rnd==5: print('FALHA',col,k,s,json.dumps(r.get('data') or r)[:250])
    pending=sorted(set(left))
    if not pending: break
made['A']['church_members']=None
json.dump(made,open(WORK+'/made.json','w'))
print('criados B:',len(made['B']),'faltam:',pending)
