"""Site de test jetable : copie du code, clan fictif, serveur PHP local."""
import datetime,glob,hashlib,json,os,random,re,secrets,shutil,socket,subprocess,sys,tempfile,time,urllib.error,urllib.request
if hasattr(sys.stdout,'reconfigure'): sys.stdout.reconfigure(encoding='utf-8')

RACINE=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GARDE="<?php http_response_code(404); exit; ?>\n"
# Les dates des tests sont écrites pour la semaine du jeudi 17/12/2026, puis décalées de semaines entières jusqu'à aujourd'hui
REF=datetime.date(2026,12,17)
SEMAINES=(datetime.date.today()-REF).days//7+int(os.environ.get('ER2_TEST_SEMAINES','0'))
def jour(s): return (datetime.date.fromisoformat(s)+datetime.timedelta(weeks=SEMAINES)).isoformat()

def php():
    p=os.environ.get('PHP') or shutil.which('php')
    if not p:
        l=glob.glob(os.path.join(os.environ.get('LOCALAPPDATA',''),'Microsoft/WinGet/Packages/PHP.PHP.8*/php.exe'))
        p=sorted(l)[-1] if l else None
    if not p: raise SystemExit('PHP introuvable : installe-le ou donne son chemin dans la variable PHP.')
    return p
PHP=php()
ENV={**os.environ,'ER2_TEST':'1'}

class Bilan:
    def __init__(s,nom): s.nom,s.ok,s.ko=nom,0,0
    def __call__(s,nom,vrai,detail=''):
        if vrai: s.ok+=1
        else: s.ko+=1; print('ÉCHEC',s.nom,':',nom,'|',str(detail)[:500])
    def fin(s): print(f'{s.nom} : {s.ok} ok, {s.ko} ko'); return 1 if s.ko else 0

def clan():
    random.seed(3)
    N="Kael Mirou Vexar Tolan Sybra Nerith Oxan Pyrel Quorn Ravik Selma Torvi Ulric Vanya Wyrd Xenor Yldra Zaphir Arkan Belor Cendre Dorian Elyas Faelan Gorim Hestia Ivarn Jorun Krell Lyssa Morwen Nyxar Orvan Phaedra Quilla Rhogar Styrn Thalia Umbra Valkor Wendal Xylia Yorick Zelda Aldric Brynn Corvus Drazil Eowyn Fenrir Gaius Hydra Isolde Jaxon Kyros Lucien Maelis Norrin Olwen Perrin Quade Riven Soren Tanis Uther Vesper Wulfric Xander Ysolde Zorin Astrid Balder Caelum Darius Ember Freya Galen Hadrian Idris Juno Kestrel Lorien Magnus Nadir Orion Petra Quest Rowan Saphir Tiber Ursa Viggo Wanda Xavi Yuna Zephyr Anouk Basil".split()
    P=[a+'.'+b for a in '8421' for b in '123']
    T={p:{'leader':None,'name':n} for p,n in zip(P,"Aube Brume Cendres Dague Ecume Foudre Givre Halo Ichor Jade Lune Onyx".split())}
    C=['T','De','C','Ne','Bk','M','D','Dh','B','S']; M={}
    def membre(k,c,team,r='5000'): M['m%d'%k]=dict(id='m%d'%k,n=N[k-1],c=c,r=r,a=1,team=team,pin='',discord='',discordId='',btag='')
    k=0
    for p in P:
        for j in range(8):
            k+=1; membre(k,C[k%10],p)
            if j==0: T[p]['leader']='m%d'%k
    membre(97,'B','8.2',''); membre(98,'M','','')
    M['m1']['rank']='chef_clan'
    av={i:{jour(d):{'g':random.choice(['oui','oui','oui','non','pas_sur'])} for d in ['2026-12-10','2026-12-12','2026-12-17','2026-12-19','2026-12-24'] if random.random()<.85} for i in M}
    pr={i:{jour(d):{'p':random.choice(['oui','oui','oui','non']),'t':m['team']} for d in ['2026-12-03','2026-12-05']} for i,m in M.items() if m['team']}
    res={jour(d):{p:{'r':random.choice(['gagne','perdu']),'c':'x'} for p in P} for d in ['2026-12-03','2026-12-05']}
    return dict(v=2,seq=98,ranksSet=1,teams=T,members=M,presence=pr,avail=av,results=res,notes={},settings={'riteDays':[2],'weeks':4},
        events={'seq':0,'over':{},'list':{}},absences={},points=[],allianceClans=[],campLog=[],seqAbs=0,seqPts=0,seqCl=0)

class Site:
    """Utilisation : with Site(debut25) as s. debut25 : premier jour des batailles de 25."""
    def __init__(s,debut25='2026-12-10'): s.debut=jour(debut25)
    def __enter__(s):
        s.dir=tempfile.mkdtemp(prefix='er2-test-'); s.srv=None
        try: s._ouvre()
        except BaseException: s.__exit__(); raise
        return s
    def _ouvre(s):
        l=subprocess.run(['git','ls-files','-co','--exclude-standard','-z'],cwd=RACINE,capture_output=True,check=True).stdout.decode().split('\0')
        for f in l:
            if not f or f.startswith(('tests/','wiki/','fonts/','icons/')) or not os.path.isfile(os.path.join(RACINE,f)): continue
            d=os.path.join(s.dir,f); os.makedirs(os.path.dirname(d),exist_ok=True); shutil.copyfile(os.path.join(RACINE,f),d)
        f=os.path.join(s.dir,'lib_events.php'); t=open(f,'rb').read().decode()
        t,n=re.subn(r"(const ER2_GDO25_START = ')[\d-]+'",lambda m:m[1]+s.debut+"'",t); assert n==1
        open(f,'wb').write(t.encode())
        # Mots de passe tirés au sort à chaque lancement : aucun n'est écrit dans le dépôt
        s.mdp={k:secrets.token_urlsafe(12) for k in ['password_hash','root_password_hash','root_member_hash','root_chef_hash']}
        conf=subprocess.run([PHP,'-r','$o=[];foreach(json_decode(stream_get_contents(STDIN),true) as $k=>$p)$o[$k]=password_hash($p,PASSWORD_BCRYPT,["cost"=>10]);echo json_encode($o);'],
            input=json.dumps(s.mdp),capture_output=True,text=True,check=True).stdout
        conf=json.loads(conf); open(s.dir+'/config.php','w').write('<?php return ['+','.join(f"'{k}'=>'{v}'" for k,v in conf.items())+'];')
        os.makedirs(s.dir+'/data',exist_ok=True); open(s.dir+'/data/.test','w').close()
        s.ecrire('db',clan()); now=int(time.time())
        s.jetons={u:secrets.token_hex(32) for u in ['admin','m1','m9','m97','m25','m2']}
        mark=hashlib.sha256(conf['password_hash'].encode()).hexdigest()[:16]
        s.ecrire('auth',{'sessions':{hashlib.sha256(t.encode()).hexdigest():dict(uid=u,exp=now+900000,seen=now,**({'pw':mark} if u=='admin' else {})) for u,t in s.jetons.items()}})
        with socket.socket() as q: q.bind(('127.0.0.1',0)); s.port=q.getsockname()[1]
        s.log=open(s.dir+'/php.log','wb')
        s.srv=subprocess.Popen([PHP,'-d','date.timezone=Europe/Paris','-S',f'127.0.0.1:{s.port}','-t',s.dir],stdout=s.log,stderr=s.log,env=ENV)
        for _ in range(100):
            try: socket.create_connection(('127.0.0.1',s.port),.2).close(); return
            except OSError: time.sleep(.05)
        raise SystemExit('Le serveur PHP de test ne démarre pas.')
    def __exit__(s,*a):
        if s.srv: s.srv.terminate(); s.srv.wait(); s.log.close()
        shutil.rmtree(s.dir,ignore_errors=True)
    def lire(s,n): return json.loads(open(f'{s.dir}/data/{n}.php',encoding='utf-8').read().split('\n',1)[1])
    def ecrire(s,n,o): open(f'{s.dir}/data/{n}.php','w',encoding='utf-8',newline='\n').write(GARDE+json.dumps(o,ensure_ascii=False))
    def envoi(s,chemin,corps,entetes):
        try: r=urllib.request.urlopen(urllib.request.Request(f'http://127.0.0.1:{s.port}/{chemin}',corps,entetes)); st=r.status
        except urllib.error.HTTPError as e: r=e; st=e.code
        b=r.read().decode(); h=r.headers
        try: b=json.loads(b)
        except ValueError: b=b[:600]
        return st,b,h
    def api(s,u,action,**k):
        """Appel avec la session déjà ouverte de u."""
        sp,c=('officiers','er2o') if u=='admin' else ('membre','er2')
        return s.envoi('api.php',json.dumps(dict(action=action,**k)).encode(),{'Content-Type':'application/json','X-ER2':'1','X-ER2-Space':sp,'Cookie':c+'='+s.jetons[u]})[:2]
    def erreurs_php(s): return re.findall('.*(?:Warning|Fatal|Deprecated|Notice).*',open(s.dir+'/php.log',encoding='utf-8',errors='ignore').read())
