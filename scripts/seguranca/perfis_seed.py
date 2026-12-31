# Cria, na igreja A, um usuário para cada perfil restrito (mesma senha dos outros).
import os,sys
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
T=su(); ids=json.load(open(WORK+'/ids.json')); A_=ids['churches']['A']
PERFIS={
 'musicoA':['louvor.musicas.ver','louvor.cultos.ver','louvor.escalas.ver','louvor.repertorio.ver','louvor.minhas_escalas.ver','louvor.minhas_escalas.confirmar'],
 'midiaA':['culto.midias.ver','culto.midias.novo','culto.midias.alterar','culto.midias.enviar','culto.projecao.ver'],
 'tesourariaVerA':['financeiro.painel.ver','financeiro.lancamentos.ver'],
 'secretariaA':['membresia.pessoas.ver','membresia.pessoas.novo','membresia.pessoas.alterar'],
 'semAcessoA':[],
}
ids['perfis']={}
for who,keys in PERFIS.items():
    s,p=req('POST','/api/collections/access_profiles/records',{'church_id':A_,'name':'Teste '+who,'permissions':keys,'congregations':[],'is_active':True},T)
    assert s==200,(s,p)
    s,u=req('POST','/api/collections/users/records',{'email':who.lower()+'@x.test','password':'Senha-Forte-123','passwordConfirm':'Senha-Forte-123','name':who,'verified':True},T)
    assert s==200,(s,u)
    s,m=req('POST','/api/collections/church_members/records',{'church_id':A_,'user_id':u['id'],'is_active':True,'display_name':who,'access_profiles':[p['id']]},T)
    assert s==200,(s,m)
    s,m=req('GET','/api/collections/church_members/records/'+m['id'],None,T)
    print(who,'chaves:',m.get('permissions'),'papel:',m.get('role'))
    ids['users'][who]=u['id']; ids['perfis'][who]=keys
json.dump(ids,open(WORK+'/ids.json','w'))
