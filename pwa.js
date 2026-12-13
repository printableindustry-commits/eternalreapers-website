'use strict';
// Appli installable (PWA) : enregistrement du service worker (sw.js, portée ./) et bouton « Installer l'appli ».
// UNE seule appli pour tout le site (manifest-membre.webmanifest, lié par les trois pages) : installée depuis n'importe
// quel espace, elle rouvre le dernier espace utilisé (index.html redirige au lancement, voir er2.space).
// Pourquoi : trois applis de même portée (./) se bloquent sur Android (Chrome refuse d'installer la 2e, menu
// « Ouvrir dans l'application » à la place d'« Installer »).
// Le point d'entrée ne disparaît jamais tant qu'on n'est pas dans l'appli : il installe (beforeinstallprompt) ou ouvre
// l'aide adaptée (Android, appli déjà installée, navigateur intégré d'une autre appli, Samsung Internet, iPhone, ordinateur),
// avec un bloc « Infos techniques » pour comprendre ce qui se passe sur le téléphone.
// Le bouton est ajouté à la barre du haut des espaces connectés (membre, chef, officiers), jamais pour l'invité,
// et une entrée au menu Profil. Ce fichier enveloppe ui.topbar et ui.userMenu (aucune autre dépendance).
const ER2Pwa = (() => {
  let deferred = null, installedNow = false, relatedList = [], bipSeen = 0;
  const UA = () => navigator.userAgent || '';
  const mm = q => { try { return !!(window.matchMedia && window.matchMedia(q).matches); } catch (e) { return false; } };
  /** Déjà lancé comme appli installée ? */
  const standalone = () => mm('(display-mode: standalone)') || mm('(display-mode: fullscreen)') || mm('(display-mode: minimal-ui)') || navigator.standalone === true;
  /** iPhone, iPad (y compris iPad « bureau » qui se présente comme un Mac tactile) ou iPod. */
  const ios = () => /iPad|iPhone|iPod/.test(UA()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  /** Chrome (ou dérivé) sur Android. */
  const android = () => /Android/.test(UA()) && /Chrome\//.test(UA()) && !/Firefox/.test(UA());
  /** Navigateur intégré d'une autre appli (Discord, Messenger, Instagram…) ou WebView : installation impossible. */
  const inApp = () => /Android/.test(UA()) && (/; wv\)/.test(UA()) || /FBAN|FBAV|Instagram|Line\/|Snapchat|Discord/i.test(UA()));
  const firefox = () => /Android/.test(UA()) && /Firefox/.test(UA());
  const samsung = () => /SamsungBrowser/.test(UA());
  /** Ordinateur avec Chrome / Edge (icône d'installation dans la barre d'adresse). */
  const desktopChromium = () => !/Android|iPad|iPhone|iPod/.test(UA()) && /Chrome\//.test(UA()) && !ios();

  /** Ce que le bouton fait maintenant. */
  const mode = () => deferred ? 'prompt'
    : (relatedList.length || installedNow) ? 'installed'
    : inApp() ? 'inapp' : samsung() ? 'samsung' : ios() ? 'ios' : firefox() ? 'firefox' : android() ? 'android' : desktopChromium() && bipSeen ? 'desktop' : 'none';
  /** Le point d'entrée est-il utile ici ? (jamais dans l'appli elle-même) */
  const available = () => !standalone() && mode() !== 'none';

  const ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5L12 15l4.5-4.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 15.5V19h14v-3.5" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SHARE = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5v11M8 7.5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M8.5 10.5H6v9.5h12v-9.5h-2.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  const ADD = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M12 8.5v7M8.5 12h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>';
  const label = () => mode() === 'installed' ? 'Appli installée ?' : 'Installer l\'appli';

  // Dernier espace utilisé (index.html y renvoie quand l'appli est lancée depuis son icône)
  const space = /officiers\.html$/.test(location.pathname) ? 'officiers' : /chef\.html$/.test(location.pathname) ? 'chef' : 'membre';
  try { localStorage.setItem('er2.space', space); } catch (e) { /* stockage bloqué */ }

  /** Montre ou cache tous les boutons et entrées de menu selon l'état courant. */
  function refresh() {
    const on = available(), l = label();
    document.querySelectorAll('[data-x=install],[data-x=installMenu]').forEach(b => {
      b.hidden = !on;
      const t = b.querySelector('.tinstall-l') || b.querySelector('span');
      if (t && t.textContent !== l) t.textContent = l;
      if (b.dataset.x === 'install') { b.setAttribute('aria-label', l); b.title = l; }
    });
    banner();
    document.documentElement.classList.toggle('pwa-standalone', standalone());
    fit();
  }
  /** Barre chargée (desktop) : si le libellé coupe le nom du clan ou fait passer les onglets sur une ligne de plus,
   *  le bouton passe en icône seule (aria-label gardé). */
  function fit() {
    const bar = document.querySelector('#top .topbar');
    if (!bar) return;
    const b = bar.querySelector('[data-x=install]'), name = bar.querySelector('.brand b'), nav = bar.querySelector('.tnav');
    if (b) b.classList.remove('compact');
    bar.classList.remove('tight', 'tighter');
    // Bureau, barre en ligne seulement
    if (innerWidth < 760 || getComputedStyle(bar).flexDirection !== 'row') return;
    const cut = () => !!(name && name.offsetParent && name.scrollWidth > name.clientWidth + 1);
    // Onglets coupés (défilement caché) ou passés sur une deuxième ligne
    const wrap = () => {
      if (!nav || !nav.offsetParent) return false;
      if (nav.scrollWidth > nav.clientWidth + 1) return true;
      const k = [...nav.children].filter(e => e.offsetParent);
      return k.length > 1 && k[k.length - 1].offsetTop > k[0].offsetTop + 4;
    };
    const bad = () => cut() || wrap();
    if (!bad()) return;
    // 1) bouton « Installer » en icône seule ; 2) badge de rôle masqué ; 3) onglets resserrés
    const lab = b && !b.hidden && b.querySelector('.tinstall-l');
    if (lab && getComputedStyle(lab).display !== 'none') { b.classList.add('compact'); if (!bad()) return; }
    bar.classList.add('tight'); if (!bad()) return;
    bar.classList.add('tighter');
  }

  /* ---------- aides ---------- */
  const steps = list => `<ol class="pwa-steps">${list.map((s, i) => `<li><span class="pwa-n">${i + 1}</span><span>${s}</span></li>`).join('')}</ol>`;
  /** Infos techniques (repliées) : copiables, pour comprendre un souci d'installation sur un téléphone. */
  function diag() {
    const ago = bipSeen ? `oui il y a ${Math.max(1, Math.round((Date.now() - bipSeen) / 1000))} s` : 'non';
    const ch = (UA().match(/Chrome\/(\d+)/) || [])[1];
    const ver = ((document.querySelector('script[src*="pwa.js"]') || {}).src || '').split('v=')[1] || '?';
    const mf = ((document.querySelector('link[rel=manifest]') || {}).href || '').split('/').pop() || 'aucun';
    let lat = 'non'; try { lat = localStorage.getItem(LATER) ? 'oui' : 'non'; } catch (e) { lat = '?'; }
    return [`v${ver}`, `page=${space}`, `mode=${mode()}`, `proposition Chrome=${ago}`, `appli=${standalone() ? 'oui' : 'non'}`,
      `sw=${navigator.serviceWorker && navigator.serviceWorker.controller ? 'actif' : 'non'}`,
      `installée détectée=${relatedList.length}${relatedList.length ? ' [' + relatedList.map(r => String(r.url || r.id || r.platform || '').split('/').pop()).join(', ') + ']' : ''}`,
      `installée cette session=${installedNow ? 'oui' : 'non'}`, `plus tard=${lat}`, `manifeste=${mf}`,
      `navigateur=${inApp() ? 'intégré' : samsung() ? 'samsung' : ios() ? 'ios' : android() ? 'chrome-android' : 'autre'}${ch ? ' · Chrome/' + ch : ''}`].join(' · ');
  }
  const diagBlock = () => `<details class="pwa-diag"><summary>Infos techniques</summary><p data-x="pwaDiag">${diag().replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))}</p>
    <button type="button" class="btn small" data-x="pwaCopy">Copier</button></details>`;
  /** Feuille d'aide : bouton « Installer maintenant » si Chrome propose l'installation pendant qu'elle est ouverte. */
  async function help(title, html) {
    const p = ui.sheet({ title, html: html + diagBlock(), actions: [{ label: 'Compris', value: true, kind: 'main' }] });
    requestAnimationFrame(() => {
      const c = document.querySelector('[data-x=pwaCopy]');
      if (c) c.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(diag()); ui.toast('Infos copiées'); } catch (e) { ui.toast('Copie impossible : fais une capture d\'écran.', 'info'); }
      });
    });
    return p;
  }

  const REINSTALL = `<p class="pwa-h">Réinstaller après une désinstallation</p>${steps([
    'Ouvre <b>Paramètres du téléphone › Applications</b>, cherche <b>Reapers</b>, <b>ER Chef</b> ou <b>ER Officiers</b> et touche <b>Désinstaller</b> (pour chacune). Retirer l\'icône de l\'écran d\'accueil ne suffit pas : l\'appli reste installée.',
    'Ferme complètement Chrome (<b>Paramètres › Applications › Chrome › Forcer l\'arrêt</b>), puis rouvre cette page.',
    'Touche ce bouton de nouveau, ou Chrome <b>⋮ › Installer l\'application</b>.'])}`;

  /** Chrome Android sans proposition d'installation. */
  function androidHelp() {
    return help('Installer l\'appli', `${steps([
      'Touche le menu <b>⋮</b> en haut à droite de Chrome.',
      'Choisis <b>« Installer l\'application »</b> (ou <b>« Ajouter à l\'écran d\'accueil »</b> puis <b>Installer</b>).'])}
      <p class="pwa-h">Tu ne vois pas « Installer » ?</p>
      <ul class="pwa-tips">
        <li><b>Le menu affiche « Ouvrir dans l'application » ?</b> Une appli Eternal Reapers est encore installée (Reapers, ER Chef ou ER Officiers) : ouvre-la depuis son icône, ou désinstalle-la complètement (voir plus bas).</li>
        <li><b>Tu viens d'ouvrir la page ?</b> Touche-la une fois, attends une dizaine de secondes puis recharge : Chrome ne propose l'installation qu'après un petit moment.</li>
        <li><b>Bloqueur de pubs ou « DNS privé »</b> (AdGuard, NextDNS…) : coupe-le le temps de l'installation, ou passe en 4G/5G.</li>
        <li><b>Toujours rien ?</b> <b>⋮ › Ajouter à l'écran d'accueil › Créer un raccourci</b> donne aussi une icône, et tu restes connecté.</li>
      </ul>${REINSTALL}`);
  }
  /** Appli détectée sur le téléphone (ou installée pendant cette visite). */
  function installedHelp() {
    return help('L\'appli est déjà sur ton téléphone', `<ul class="pwa-tips">
        <li>Ouvre-la depuis l'icône <b>Reapers</b> de ton écran d'accueil, ou Chrome <b>⋮ › Ouvrir dans l'application</b>.</li>
        <li><b>Tu ne trouves plus l'icône ?</b> Elle a sans doute seulement été retirée de l'écran d'accueil : l'appli est toujours installée.</li>
      </ul>${REINSTALL}`);
  }
  function inAppHelp() {
    return help('Ouvre la page dans Chrome', `<p>Tu es dans le navigateur d'une autre appli (Discord, Messenger…), qui ne sait pas installer.</p>${steps([
      'Touche <b>⋮</b> (ou <b>…</b>) puis <b>« Ouvrir dans Chrome »</b> (ou « Ouvrir dans le navigateur »).',
      'Dans Chrome, touche <b>Installer l\'appli</b>.'])}`);
  }
  function samsungHelp() {
    return help('Installer l\'appli', steps([
      'Touche le menu <b>≡</b> en bas de Samsung Internet.',
      'Choisis <b>« Ajouter la page à » › « Écran d\'accueil »</b>.']));
  }
  function firefoxHelp() {
    return help('Installer l\'appli', steps([
      'Touche le menu <b>⋮</b> de Firefox.',
      'Choisis <b>« Installer »</b> ou <b>« Ajouter à l\'écran d\'accueil »</b> (parfois rangé sous <b>« Plus »</b>).']));
  }
  function desktopHelp() {
    return help('Installer l\'appli', steps([
      'Clique sur l\'icône d\'installation <span class="pwa-ico">' + ICON + '</span> à droite de la barre d\'adresse,',
      'ou menu <b>⋮ › Caster, enregistrer et partager › Installer la page en tant qu\'application</b>.']));
  }
  /** Aide iPhone / iPad : Partager ▸ « Sur l'écran d'accueil ». */
  function iosHelp() {
    const ipad = /iPad/.test(UA()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const where = ipad ? 'en haut de l\'écran' : 'en bas de l\'écran';
    const html = `<ol class="pwa-steps">
      <li><span class="pwa-n">1</span><span>Touche le bouton <b>Partager</b> <span class="pwa-ico">${SHARE}</span> ${where} de Safari.</span></li>
      <li><span class="pwa-n">2</span><span>Choisis <b>« Sur l'écran d'accueil »</b> <span class="pwa-ico">${ADD}</span>, puis <b>Ajouter</b>.</span></li>
    </ol>
    <p class="pwa-note">${space === 'officiers'
      ? 'Dans l\'appli installée sur iPhone, il faudra entrer le mot de passe officier une fois.'
      : 'Dans l\'appli installée sur iPhone, il faudra entrer ton code une fois.'}</p>`;
    return ui.sheet({ title: 'Installer l\'appli', html, actions: [{ label: 'Compris', value: true, kind: 'main' }] });
  }

  /** Mobile : bandeau bien visible sous le titre de la page (le bouton de la barre du haut n'est qu'une icône).
   *  Seulement quand on peut vraiment installer (pas pour « appli déjà installée »). « Plus tard » le masque 14 jours. */
  const LATER = 'er2.pwaLater', DAYS14 = 14 * 864e5;
  const later = () => { try { return Date.now() - (+localStorage.getItem(LATER) || 0) < DAYS14; } catch (e) { return false; } };
  function banner() {
    const old = document.querySelector('.pwa-banner');
    // Sous le titre ; « Mon groupe » a le sien (.ghead), « Moi » n'en a pas : après la carte de bienvenue
    const hello = document.querySelector('#view .moi-page .hello');
    const head = document.querySelector('#view .vbar') || document.querySelector('#view .ghead') || (hello && (hello.closest('.card') || hello));
    const m = mode();
    const on = innerWidth < 760 && available() && (m === 'prompt' || m === 'android' || m === 'ios' || m === 'samsung' || m === 'firefox') && !later()
      && !!document.querySelector('#top [data-x=install]') && !!head;
    if (!on) { if (old) old.remove(); return; }
    if (old && old.previousElementSibling === head) return;
    if (old) old.remove();
    const d = document.createElement('div');
    d.className = 'pwa-banner';
    d.innerHTML = `<button type="button" class="pwa-go">${ICON}<span><b>Installer l'appli</b><small>Une icône sur ton écran d'accueil, tu restes connecté</small></span></button>
      <button type="button" class="pwa-later" aria-label="Masquer pour l'instant">Plus tard</button>`;
    d.querySelector('.pwa-go').addEventListener('click', install);
    d.querySelector('.pwa-later').addEventListener('click', () => { try { localStorage.setItem(LATER, String(Date.now())); } catch (e) { /* stockage bloqué */ } d.remove(); });
    head.after(d);
  }

  /** Clic sur « Installer l'appli » / « Appli installée ? ». */
  async function install() {
    switch (mode()) {
      case 'prompt': {
        const ev = deferred;
        deferred = null; // prompt() ne sert qu'une fois ; Chrome renverra beforeinstallprompt s'il le peut encore
        try {
          await ev.prompt();
          const choice = await ev.userChoice;
          // « accepted » ne suffit pas (la création de l'appli peut encore échouer) : on attend appinstalled
          if (!choice || choice.outcome !== 'accepted') { refresh(); return; }
        } catch (e) { refresh(); return android() ? androidHelp() : undefined; }
        refresh();
        return;
      }
      case 'installed': return installedHelp();
      case 'inapp': return inAppHelp();
      case 'samsung': return samsungHelp();
      case 'firefox': return firefoxHelp();
      case 'ios': return iosHelp();
      case 'android': return androidHelp();
      case 'desktop': return desktopHelp();
    }
  }

  const button = () => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tinstall'; b.dataset.x = 'install';
    const l = label();
    b.setAttribute('aria-label', l); b.title = l;
    b.innerHTML = ICON + `<span class="tinstall-l">${l}</span>`;
    b.hidden = !available();
    b.addEventListener('click', install);
    return b;
  };

  // Barre du haut : bouton à gauche du nom (espaces connectés seulement : opts.user est absent pour l'invité)
  if (typeof ui === 'object' && ui && typeof ui.topbar === 'function') {
    const topbar = ui.topbar;
    ui.topbar = function (o) {
      const t = topbar.apply(this, arguments);
      if (o && o.user) {
        const right = t.querySelector('.tright'), me = right && right.querySelector('[data-x=me]');
        if (right) { right.insertBefore(button(), me || null); requestAnimationFrame(fit); }
      }
      return t;
    };
  }
  // Menu Profil : entrée « Installer » (menus connectés : ils ont « Déconnexion »)
  if (typeof ui === 'object' && ui && typeof ui.userMenu === 'function') {
    const userMenu = ui.userMenu;
    ui.userMenu = function (build) {
      return userMenu.call(this, m => {
        build(m);
        if (!m.querySelector('#logout') || !available()) return;
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'mi'; b.dataset.x = 'installMenu'; b.setAttribute('role', 'menuitem');
        b.innerHTML = `<span>${label()}</span>` + ICON;
        b.addEventListener('click', () => { if (ui.closeMenu) ui.closeMenu(); install(); });
        m.insertBefore(b, m.querySelector('#logout'));
      });
    };
  }

  // Chrome propose l'installation : l'appli n'est donc pas installée (on oublie toute détection précédente)
  addEventListener('beforeinstallprompt', e => {
    e.preventDefault(); deferred = e; bipSeen = Date.now(); relatedList = []; installedNow = false; refresh();
  });
  addEventListener('appinstalled', () => {
    installedNow = true; deferred = null; refresh();
    if (typeof ui === 'object' && ui.toast) ui.toast('Appli installée : retrouve-la sur ton écran d\'accueil.');
  });
  try {
    const q = window.matchMedia && window.matchMedia('(display-mode: standalone)');
    if (q && q.addEventListener) q.addEventListener('change', refresh);
  } catch (e) { /* ancien navigateur */ }

  // Chrome Android : notre appli encore présente sur le téléphone ? Relu à chaque retour sur l'onglet
  // (désinstallée dans les paramètres puis retour : le bouton se met à jour sans recharger). Indice seulement, jamais un blocage.
  async function recheck() {
    try { relatedList = navigator.getInstalledRelatedApps ? ((await navigator.getInstalledRelatedApps()) || []) : []; }
    catch (e) { relatedList = []; }
    if (deferred) relatedList = [];
    refresh();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheck(); });
  addEventListener('pageshow', e => { if (e.persisted) recheck(); });

  // Service worker : portée limitée au dossier de la V2 ; le fichier sw.js est toujours relu sur le réseau
  if ('serviceWorker' in navigator && window.isSecureContext) {
    const reg = () => navigator.serviceWorker.register('sw.js', { scope: './', updateViaCache: 'none' }).catch(() => { /* navigation privée, etc. */ });
    if (document.readyState === 'complete') reg(); else addEventListener('load', reg);
  }
  document.addEventListener('er2:render', () => { fit(); banner(); });
  addEventListener('resize', () => requestAnimationFrame(() => { fit(); banner(); }));
  document.addEventListener('DOMContentLoaded', () => { refresh(); recheck(); });

  return { available, standalone, ios, android, mode, install, iosHelp, androidHelp, installedHelp, refresh, recheck, diag };
})();
