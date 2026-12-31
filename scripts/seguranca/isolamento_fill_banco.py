# Coleções que a API não deixa criar com dados de mentira (hooks exigem senha, categoria certa
# etc.): grava 1 registro de cada igreja direto no banco, só para o teste de isolamento.
import os,sys,json,sqlite3,random,string
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from lib import *
c=sqlite3.connect(DB)
ids=json.load(open(WORK+'/ids.json')); made=json.load(open(WORK+'/made.json'))
todas=[n for (n,) in c.execute("select name from _collections where system=0 and fields like '%\"church_id\"%'")]
for col in todas:
    for k in 'AB':
        if made[k].get(col): continue
        ch=ids['churches'][k]
        ex=c.execute(f'select id from "{col}" where church_id=? limit 1',(ch,)).fetchone()
        if ex: made[k][col]=ex[0]; continue
        rid=''.join(random.choice(string.ascii_lowercase+string.digits) for _ in range(15))
        f=json.loads(c.execute('select fields from _collections where name=?',(col,)).fetchone()[0])
        cols=['id','church_id']; vals=[rid,ch]
        for x in f:
            if x['name'] in('id','church_id'): continue
            if x['type'] in('text','editor') and not x.get('pattern'): cols.append(x['name']); vals.append('SEGREDO-'+k+'-'+col)
            elif x['type']=='json': cols.append(x['name']); vals.append(json.dumps({'k':'SEGREDO-'+k}))
            elif x['type']=='relation' and x.get('required'): cols.append(x['name']); vals.append(ids['users']['master'+k])
            elif x['type']=='autodate': cols.append(x['name']); vals.append('2026-12-30 10:00:00.000Z')
        try:
            c.execute(f'insert into "{col}" ({",".join(chr(34)+x+chr(34) for x in cols)}) values ({",".join("?"*len(vals))})',vals); made[k][col]=rid
        except Exception as e: print('não deu',col,e)
c.commit(); json.dump(made,open(WORK+'/made.json','w'))
print('igreja B com registro em',len(made['B']),'de',len(todas),'coleções')
