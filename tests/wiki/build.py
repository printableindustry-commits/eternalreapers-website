# -*- coding: utf-8 -*-
"""Refait le wiki : site de démo fictif, captures encadrées, pages HTML.  Usage : python tests/wiki/build.py
À relancer à chaque écran ajouté ou modifié (contenu dans guide.py). Demande Python + PHP + Node + Edge."""
import json, os, subprocess, sys, tempfile, time, shutil, glob
ICI = os.path.dirname(os.path.abspath(__file__)); R = os.path.dirname(os.path.dirname(ICI)); W = R + '/wiki'
sys.path.insert(0, ICI)
from guide import PAGES

def captures():
    specs = {}
    for f, _, _, secs in PAGES:
        for a, _, _, c in secs:
            if c:
                name = 'guide-' + ('connexion' if a == 'connexion' else f.split('-')[1] + '-' + a)
                specs[name] = dict(c, name=name, marks=[m[0] for m in c['marks']], full=c['h'])
    tmp = tempfile.mkdtemp(prefix='wiki-'); os.mkdir(tmp + '/out'); os.mkdir(tmp + '/raw')
    demo = subprocess.Popen([sys.executable, ICI + '/demo.py', tmp + '/site.json'])
    try:
        for _ in range(120):
            if os.path.exists(tmp + '/site.json') and os.path.getsize(tmp + '/site.json'): break
            time.sleep(.25)
        lots = [list(specs.values())[k::4] for k in range(4)]
        procs = []
        for k, lot in enumerate(lots):
            json.dump(lot, open(f'{tmp}/s{k}.json', 'w'))
            procs.append(subprocess.Popen(['node', ICI + '/captures.js', f's{k}.json'], cwd=tmp, stdout=open(f'{tmp}/l{k}.txt', 'w', encoding='utf-8'), stderr=subprocess.STDOUT))
        for p in procs: p.wait(timeout=100)
        log = ''.join(open(f'{tmp}/l{k}.txt', encoding='utf-8', errors='replace').read() for k in range(4))
        from PIL import Image
        os.makedirs(W + '/img', exist_ok=True)
        for n in specs:
            Image.open(f'{tmp}/out/{n}.png').convert('RGB').quantize(160, dither=Image.Dither.NONE).save(f'{W}/img/{n}.png', optimize=True)
        bad = [l for l in log.splitlines() if 'MANQUE' in l or 'ERREUR' in l]
        print(len(specs), 'captures ;', len(bad), 'à revoir'); print('\n'.join(bad))
    finally:
        # sous Windows, terminate() laisserait le serveur PHP de la démo ouvert : on arrête tout son arbre
        if os.name == 'nt': subprocess.run(['taskkill', '/T', '/F', '/PID', str(demo.pid)], capture_output=True)
        else: demo.terminate()

def pages():
    base = open(W + '/installer-appli.html', encoding='utf-8').read()
    style = base[base.index('<style>') + 7: base.index('</style>')]
    style += ('\nsection.space h2{margin-bottom:6px}.shot{display:grid;gap:18px;align-items:start}.shot img{width:100%;border-radius:12px;border:1px solid var(--line)}'
              '\n.shot.tel{grid-template-columns:minmax(0,360px) minmax(0,1fr)}\nol.marks{list-style:none;margin:0;padding:0;display:grid;gap:10px}ol.marks li{display:flex;gap:10px;align-items:flex-start}ol.marks span+span{padding-top:3px}'
              '\n@media(max-width:760px){.shot.tel{grid-template-columns:1fr}}\n')
    wiki = [('guide-membre', 'Membre'), ('guide-chef', 'Chef de guerre'), ('guide-officiers', 'Officiers'), ('installer-appli', 'Installer l\'appli')]
    for f, titre, intro, secs in PAGES:
        h = ['<!doctype html>\n<html lang="fr">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">',
             f'<title>{titre} · Eternal Reapers</title>\n<meta name="robots" content="noindex">\n<link rel="icon" href="../icons/icon-192.png">\n<style>{style}</style>\n</head>\n<body>',
             '<header><img src="../icons/icon-192.png" alt=""><b>Eternal Reapers · Wiki</b></header>\n<main>', f'  <h1>{titre}</h1>\n  <p class="lead">{intro}</p>',
             '  <nav class="tabs" aria-label="Guides">' + ''.join(f'<a href="{k}.html"' + (' aria-current="page" style="border-color:var(--gold);color:var(--gold)"' if k == f else '') + f'>{v}</a>' for k, v in wiki) + '</nav>',
             '  <nav class="tabs" aria-label="Sommaire">' + ''.join(f'<a href="#{a}">{t.split(" :")[0]}</a>' for a, t, _, _ in secs) + '</nav>']
        for a, t, texte, c in secs:
            h.append(f'  <section class="space" id="{a}">\n    <h2>{t}</h2>\n    <p class="who">{texte}</p>')
            if c:
                n = 'guide-' + ('connexion' if a == 'connexion' else f.split('-')[1] + '-' + a)
                tel = ' tel' if c['w'] < 700 else ''
                li = ''.join(f'<li><span class="num">{i}</span><span>{m[1]}</span></li>' for i, m in enumerate(c['marks'], 1))
                h.append(f'    <div class="shot{tel}"><figure><a href="img/{n}.png"><img loading="lazy" src="img/{n}.png" alt="Écran « {t} » avec les zones numérotées"></a></figure>\n      <ol class="marks">{li}</ol></div>')
            h.append('  </section>')
        h.append('</main>\n<footer>Les noms des captures sont fictifs.</footer>\n</body>\n</html>\n')
        open(f'{W}/{f}.html', 'w', encoding='utf-8', newline='\r\n').write('\n'.join(h))

if __name__ == '__main__':
    if '--pages' not in sys.argv: captures()
    pages(); print('pages écrites')
