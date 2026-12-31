import os,sys
import json,random
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
T=su()
st,_=req('PATCH','/api/settings',{'rateLimits':{'enabled':False}},T); print('ratelimit off',st)
C,idmap=cols()
def mk(col,body):
    s,r=req('POST','/api/collections/%s/records'%col,body,T); 
    if s!=200: print('ERR',col,s,str(r)[:300])
    return r
churches={}
for k in 'AB':
    churches[k]=mk('churches',{'name':'Igreja '+k,'slug':'igreja-'+k.lower(),'doc_cnpj':'00.000.000/000%s-00'%('1' if k=='A' else '2'),'doc_address':'Rua Secreta '+k})['id']
users={}
for k,role in [('masterA','MASTER'),('membroA','MUSICO'),('masterB','MASTER')]:
    u=mk('users',{'email':k.lower()+'@x.test','password':'Senha-Forte-123','passwordConfirm':'Senha-Forte-123','name':k,'verified':True})
    users[k]=u['id']
    ch=churches[k[-1]]
    m=mk('church_members',{'church_id':ch,'user_id':u['id'],'role':role,'is_active':True,'display_name':k,'is_master':role=='MASTER'})
json.dump({'churches':churches,'users':users},open(WORK+'/ids.json','w'))
print(churches,users)
