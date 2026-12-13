'use strict';
// xlsx-lite : lecture / écriture minimale de fichiers .xlsx, sans dépendance.
// ER2Xlsx.read(ArrayBuffer|Uint8Array|Blob) → Promise<{sheets:[{name, state, rows}]}>
// ER2Xlsx.write([{name, rows, widths?, freeze?:{r,c}, bold?:[lignes]}]) → Promise<Blob>
// Lecture : zip (stored / deflate via DecompressionStream), chaînes partagées, styles (dates), cellules.
// Écriture : chaînes inlineStr, nombres, dates AAAA-MM-JJ → série Excel au format jj/mm/aaaa.
(function (root) {
  const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const NS = 'http://schemas.openxmlformats.org/';
  const DAY = 86400000, EPOCH = Date.UTC(1899, 11, 30);

  // ---------- zip ----------
  async function pipeBytes(u8, stream) {
    // Chemin navigateur / Node ≥ 18 (DecompressionStream, CompressionStream)
    const out = new Blob([u8]).stream().pipeThrough(stream);
    return new Uint8Array(await new Response(out).arrayBuffer());
  }
  async function inflate(u8) {
    if (typeof DecompressionStream === 'function') return pipeBytes(u8, new DecompressionStream('deflate-raw'));
    if (typeof require === 'function') return new Uint8Array(require('zlib').inflateRawSync(u8));
    throw new Error('Décompression indisponible dans ce navigateur.');
  }
  async function deflate(u8) {
    if (typeof CompressionStream !== 'function') return null;
    try { return await pipeBytes(u8, new CompressionStream('deflate-raw')); } catch (e) { return null; }
  }

  // Lit le répertoire central et renvoie {nom → fonction async () → Uint8Array}
  function unzip(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('Fichier non reconnu : ce n’est pas un classeur .xlsx.');
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    if (p === 0xffffffff) throw new Error('Classeur trop volumineux (zip64 non pris en charge).');
    const dec = new TextDecoder('utf-8'), files = {};
    for (let k = 0; k < count; k++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error('Classeur .xlsx endommagé (répertoire zip).');
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const off = dv.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen)).replace(/\\/g, '/').replace(/^\//, '');
      p += 46 + nlen + elen + clen;
      files[name] = async () => {
        if (dv.getUint32(off, true) !== 0x04034b50) throw new Error('Classeur .xlsx endommagé (entrée ' + name + ').');
        const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
        const data = u8.subarray(start, start + csize);
        if (method === 0) return data;
        if (method === 8) return inflate(data);
        throw new Error('Compression zip non prise en charge (' + method + ').');
      };
    }
    return files;
  }

  let crcTable = null;
  function crc32(u8) {
    if (!crcTable) {
      crcTable = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crcTable[n] = c >>> 0; }
    }
    let c = 0xffffffff;
    for (let i = 0; i < u8.length; i++) c = crcTable[(c ^ u8[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  async function zip(entries) {
    const enc = new TextEncoder(), now = new Date(), parts = [], central = [];
    const dtime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const ddate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    let offset = 0;
    for (const e of entries) {
      const name = enc.encode(e.name), raw = enc.encode(e.text), crc = crc32(raw);
      const z = await deflate(raw), method = z && z.length < raw.length ? 8 : 0, data = method ? z : raw;
      const head = (sig, size) => { const b = new Uint8Array(size), v = new DataView(b.buffer); v.setUint32(0, sig, true); return [b, v]; };
      const [lh, lv] = head(0x04034b50, 30);
      lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true); lv.setUint16(8, method, true);
      lv.setUint16(10, dtime, true); lv.setUint16(12, ddate, true); lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true); lv.setUint32(22, raw.length, true); lv.setUint16(26, name.length, true);
      const [ch, cv] = head(0x02014b50, 46);
      cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, method, true);
      cv.setUint16(12, dtime, true); cv.setUint16(14, ddate, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true); cv.setUint32(24, raw.length, true); cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true);
      parts.push(lh, name, data); central.push(ch, name);
      offset += 30 + name.length + data.length;
    }
    const cdSize = central.reduce((s, b) => s + b.length, 0);
    const end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, entries.length, true); ev.setUint16(10, entries.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end]), { type: MIME });
  }

  // ---------- XML minimal (balayage par expressions régulières, linéaire) ----------
  const ENT = { lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' };
  function unxml(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (m, e) =>
      e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e]);
  }
  // _xHHHH_ : caractères échappés par Excel (_x000D_ = retour chariot, _x005F_ = « _ »)
  function unescX(s) { return s.indexOf('_x') < 0 ? s : s.replace(/_x([0-9A-Fa-f]{4})_/g, (m, h) => String.fromCharCode(parseInt(h, 16))); }
  function attrs(s) {
    const o = {}, re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(s))) { const v = unxml(m[2] !== undefined ? m[2] : m[3]); o[m[1]] = v; o[m[1].replace(/^.*:/, '')] = o[m[1].replace(/^.*:/, '')] ?? v; }
    return o;
  }
  // Balises <tag …/> ou <tag …>…</tag> (préfixe d'espace de noms facultatif)
  function tags(xml, tag, fn) {
    const re = new RegExp('<(?:\\w+:)?' + tag + '\\b([^>]*?)(?:/>|>([\\s\\S]*?)</(?:\\w+:)?' + tag + '>)', 'g');
    let m;
    while ((m = re.exec(xml))) fn(attrs(m[1]), m[2]);
  }
  function inner(xml, tag) {
    const m = new RegExp('<(?:\\w+:)?' + tag + '\\b[^>]*?(?:/>|>([\\s\\S]*?)</(?:\\w+:)?' + tag + '>)').exec(xml);
    return m ? (m[1] || '') : null;
  }
  // Texte riche : concaténation des <t>, hors annotations phonétiques <rPh>
  function richText(xml) {
    let out = '';
    tags(xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, ''), 't', (a, t) => { if (t) out += t; });
    return unescX(unxml(out));
  }
  function resolve(base, target) {
    if (target[0] === '/') return target.slice(1);
    const parts = base.split('/').slice(0, -1);
    for (const seg of target.split('/')) { if (seg === '..') parts.pop(); else if (seg && seg !== '.') parts.push(seg); }
    return parts.join('/');
  }
  async function rels(files, path) {
    const i = path.lastIndexOf('/'), rp = (i < 0 ? '' : path.slice(0, i + 1)) + '_rels/' + path.slice(i + 1) + '.rels';
    const map = {};
    if (files[rp]) tags(await text(files, rp), 'Relationship', (a) => { map[a.Id] = { target: resolve(path, a.Target || ''), type: a.Type || '' }; });
    return map;
  }
  async function text(files, path) {
    if (!files[path]) return null;
    return new TextDecoder('utf-8').decode(await files[path]());
  }

  // ---------- dates ----------
  function isDateFmt(id, code) {
    if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47)) return true;
    if (!code) return false;
    const s = code.split(';')[0].replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/[\\_*]./g, '');
    return /[dmy]/i.test(s);
  }
  function serialToISO(n, d1904) {
    let days = Math.floor(n + 1e-9);
    if (d1904) days += 1462;
    else if (days < 60) days += 1; // bug Excel : 29/02/1900 fictif (série 60 → 28/02/1900)
    const d = new Date(EPOCH + days * DAY);
    return d.toISOString().slice(0, 10);
  }
  function isoToSerial(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return null;
    const t = Date.UTC(+m[1], +m[2] - 1, +m[3]), d = new Date(t);
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3] || +m[1] < 1900) return null;
    const n = Math.round((t - EPOCH) / DAY);
    return n < 61 ? n - 1 : n;
  }

  // ---------- lecture ----------
  function colIndex(ref) {
    let c = 0, i = 0;
    for (; i < ref.length; i++) { const k = ref.charCodeAt(i); if (k < 65 || k > 90) break; c = c * 26 + k - 64; }
    return { c: c - 1, r: parseInt(ref.slice(i), 10) - 1 };
  }
  function parseSheet(xml, ss, dateXf, d1904) {
    const rows = [];
    let r = -1;
    const data = inner(xml, 'sheetData') || '';
    tags(data, 'row', (ra, body) => {
      r = ra.r ? +ra.r - 1 : r + 1;
      if (!body) return;
      let c = -1;
      tags(body, 'c', (a, cb) => {
        if (a.r) { const p = colIndex(a.r.replace(/\$/g, '')); c = p.c; } else c++;
        if (!cb) return;
        const t = a.t || 'n', vx = inner(cb, 'v'), v = vx === null ? null : unxml(vx);
        let val = null;
        if (t === 's') val = v === null ? null : (ss[+v] ?? null);
        else if (t === 'inlineStr') { const is = inner(cb, 'is'); val = is === null ? null : richText(is); }
        else if (t === 'str' || t === 'e') val = v ? unescX(v) : null; // formule sans valeur en cache → vide
        else if (t === 'b') val = v === null ? null : v.trim() === '1' || v.trim() === 'true';
        else if (t === 'd') val = v ? v.slice(0, 10) : null;
        else if (v !== null && v.trim() !== '') {
          const n = Number(v);
          val = isNaN(n) ? v : (dateXf[+(a.s || 0)] ? serialToISO(n, d1904) : n);
        }
        if (val === null) return;
        (rows[r] || (rows[r] = []))[c] = val;
      });
    });
    let last = -1;
    for (let i = 0; i < rows.length; i++) if (rows[i]) last = i;
    rows.length = last + 1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i] || (rows[i] = []);
      for (let j = 0; j < row.length; j++) if (row[j] === undefined) row[j] = null;
    }
    return rows;
  }

  async function read(input) {
    if (input && typeof input.arrayBuffer === 'function' && !(input instanceof Uint8Array)) input = await input.arrayBuffer();
    const u8 = input instanceof Uint8Array ? input : new Uint8Array(input);
    const files = unzip(u8);
    let wbPath = 'xl/workbook.xml';
    const root = await rels(files, '');
    for (const id in root) if (/officeDocument$/.test(root[id].type)) wbPath = root[id].target;
    const wb = await text(files, wbPath);
    if (wb === null) throw new Error('Classeur .xlsx invalide : workbook.xml absent.');
    const wbRels = await rels(files, wbPath);
    let ssPath = null, stPath = null;
    for (const id in wbRels) {
      if (/\/sharedStrings$/.test(wbRels[id].type)) ssPath = wbRels[id].target;
      if (/\/styles$/.test(wbRels[id].type)) stPath = wbRels[id].target;
    }
    const ss = [];
    const ssx = await text(files, ssPath || 'xl/sharedStrings.xml');
    if (ssx) tags(ssx, 'si', (a, body) => { ss.push(body ? richText(body) : ''); });
    const dateXf = [];
    const stx = await text(files, stPath || 'xl/styles.xml');
    if (stx) {
      const fmts = {};
      tags(inner(stx, 'numFmts') || '', 'numFmt', (a) => { fmts[+a.numFmtId] = a.formatCode || ''; });
      tags(inner(stx, 'cellXfs') || '', 'xf', (a) => { const id = +(a.numFmtId || 0); dateXf.push(isDateFmt(id, fmts[id])); });
    }
    let d1904 = false;
    tags(wb, 'workbookPr', (a) => { d1904 = a.date1904 === '1' || a.date1904 === 'true'; });
    const sheets = [];
    const list = [];
    tags(inner(wb, 'sheets') || '', 'sheet', (a) => list.push(a));
    for (const a of list) {
      const rel = wbRels[a['r:id'] || a.id];
      const xml = rel ? await text(files, rel.target) : null;
      sheets.push({ name: a.name || '', state: a.state || 'visible', rows: xml ? parseSheet(xml, ss, dateXf, d1904) : [] });
    }
    return { sheets };
  }

  // ---------- écriture ----------
  function xesc(s) {
    return String(s)
      .replace(/_(x[0-9A-Fa-f]{4}_)/g, '_x005F_$1')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|\p{Cs}/gu, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
      .replace(/\r/g, '&#13;'); // CR conserv\u00E9 malgr\u00E9 la normalisation des fins de ligne XML
  }
  function colName(c) {
    let s = '';
    for (c++; c > 0; c = Math.floor((c - 1) / 26)) s = String.fromCharCode(65 + (c - 1) % 26) + s;
    return s;
  }
  function sheetNames(sheets) {
    const used = new Set();
    return sheets.map((sh, i) => {
      let base = String(sh.name ?? '').replace(/[\[\]:*?\/\\]/g, ' ').replace(/^'+|'+$/g, '').trim().slice(0, 31).trim() || 'Feuille ' + (i + 1);
      let name = base;
      for (let k = 2; used.has(name.toLowerCase()); k++) { const suf = ' (' + k + ')'; name = base.slice(0, 31 - suf.length) + suf; }
      used.add(name.toLowerCase());
      return name;
    });
  }
  function cellXml(ref, v, bold) {
    if (v === null || v === undefined || v === '') return '';
    if (v instanceof Date && !isNaN(v)) {
      v = v.getFullYear() + '-' + String(v.getMonth() + 1).padStart(2, '0') + '-' + String(v.getDate()).padStart(2, '0');
    }
    if (typeof v === 'number') return isFinite(v) ? '<c r="' + ref + '"' + (bold ? ' s="1"' : '') + '><v>' + v + '</v></c>' : '';
    if (typeof v === 'boolean') return '<c r="' + ref + '" t="b"' + (bold ? ' s="1"' : '') + '><v>' + (v ? 1 : 0) + '</v></c>';
    const s = String(v), serial = isoToSerial(s);
    if (serial !== null) return '<c r="' + ref + '" s="' + (bold ? 3 : 2) + '"><v>' + serial + '</v></c>';
    return '<c r="' + ref + '" t="inlineStr"' + (bold ? ' s="1"' : '') + '><is><t xml:space="preserve">' + xesc(s.slice(0, 32767)) + '</t></is></c>';
  }
  function sheetXml(sh, first) {
    const rows = Array.isArray(sh.rows) ? sh.rows : [], bold = new Set(sh.bold || []);
    let maxC = 0, maxR = 0;
    const out = [];
    rows.forEach((row, r) => {
      if (!Array.isArray(row)) return;
      let cells = '';
      for (let c = 0; c < row.length; c++) {
        const x = cellXml(colName(c) + (r + 1), row[c], bold.has(r));
        if (x) { cells += x; maxC = Math.max(maxC, c + 1); }
      }
      if (cells) { out.push('<row r="' + (r + 1) + '">' + cells + '</row>'); maxR = r + 1; }
    });
    const fr = Math.max(0, (sh.freeze && +sh.freeze.r) || 0), fc = Math.max(0, (sh.freeze && +sh.freeze.c) || 0);
    let view = '<sheetView workbookViewId="0"' + (first ? ' tabSelected="1"' : '') + '>';
    if (fr || fc) {
      const pane = fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight';
      view += '<pane' + (fc ? ' xSplit="' + fc + '"' : '') + (fr ? ' ySplit="' + fr + '"' : '') + ' topLeftCell="' + colName(fc) + (fr + 1) +
        '" activePane="' + pane + '" state="frozen"/><selection pane="' + pane + '"/>';
    }
    view += '</sheetView>';
    let cols = '';
    (sh.widths || []).forEach((w, i) => {
      if (+w > 0) cols += '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (Math.round((Math.min(+w, 254) + 0.72) * 100) / 100) + '" customWidth="1"/>';
    });
    return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="' + NS + 'spreadsheetml/2006/main" xmlns:r="' + NS + 'officeDocument/2006/relationships">' +
      '<dimension ref="A1' + (maxR && maxC ? ':' + colName(maxC - 1) + maxR : '') + '"/><sheetViews>' + view + '</sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' + (cols ? '<cols>' + cols + '</cols>' : '') +
      (out.length ? '<sheetData>' + out.join('') + '</sheetData>' : '<sheetData/>') +
      '<pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></worksheet>';
  }
  const STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="' + NS + 'spreadsheetml/2006/main">' +
    '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="164" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/></cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0"/></styleSheet>';

  async function write(sheets) {
    sheets = Array.isArray(sheets) && sheets.length ? sheets : [{ name: 'Feuille 1', rows: [] }];
    const names = sheetNames(sheets), head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
    const R = NS + 'officeDocument/2006/relationships', CT = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    let types = '', wbSheets = '', wbRels = '';
    const entries = [];
    sheets.forEach((sh, i) => {
      const n = i + 1;
      types += '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="' + CT + 'worksheet+xml"/>';
      wbSheets += '<sheet name="' + xesc(names[i]) + '" sheetId="' + n + '" r:id="rId' + n + '"/>';
      wbRels += '<Relationship Id="rId' + n + '" Type="' + R + '/worksheet" Target="worksheets/sheet' + n + '.xml"/>';
      entries.push({ name: 'xl/worksheets/sheet' + n + '.xml', text: sheetXml(sh, i === 0) });
    });
    const k = sheets.length + 1;
    return zip([
      { name: '[Content_Types].xml', text: head + '<Types xmlns="' + NS + 'package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="' + CT + 'sheet.main+xml"/>' + types +
        '<Override PartName="/xl/styles.xml" ContentType="' + CT + 'styles+xml"/></Types>' },
      { name: '_rels/.rels', text: head + '<Relationships xmlns="' + NS + 'package/2006/relationships">' +
        '<Relationship Id="rId1" Type="' + R + '/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', text: head + '<workbook xmlns="' + NS + 'spreadsheetml/2006/main" xmlns:r="' + R + '">' +
        '<bookViews><workbookView activeTab="0"/></bookViews><sheets>' + wbSheets + '</sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: head + '<Relationships xmlns="' + NS + 'package/2006/relationships">' + wbRels +
        '<Relationship Id="rId' + k + '" Type="' + R + '/styles" Target="styles.xml"/></Relationships>' },
      { name: 'xl/styles.xml', text: STYLES }
    ].concat(entries));
  }

  const api = { read, write };
  root.ER2Xlsx = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
