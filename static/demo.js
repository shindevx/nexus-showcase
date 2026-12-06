/* QTessa Nexus public showcase: every API call is answered from bundled sample fixtures, so the site
   works on any static host, under any sub-path (GitHub Pages, Vercel). Reads load fixtures/*.json;
   writes are handled in this tab only (nothing is saved anywhere). Runs before app.js. */
(function () {
  var realFetch = window.fetch.bind(window);
  var ss = window.sessionStorage, ls = window.localStorage;
  var SCRIPT = document.currentScript && document.currentScript.src;
  var ROOT = new URL('../', SCRIPT || location.href);          // site root (folder holding index.html), with trailing slash
  var ROOT_PATH = ROOT.pathname;                                // "/" or "/nexus-showcase/"
  var manifest = null;
  function R(p) { return new URL(p, ROOT).href; }
  function jget(k, d) { try { var v = JSON.parse(ss.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
  function jset(k, v) { try { ss.setItem(k, JSON.stringify(v)); } catch (e) {} }
  function nowIso(offMin) {
    var d = new Date(Date.now() - (offMin || 0) * 60000), z = -d.getTimezoneOffset(), s = z >= 0 ? '+' : '-', a = Math.abs(z);
    var p = function (n) { return String(n).padStart(2, '0'); };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()) + s + p(Math.floor(a / 60)) + ':' + p(a % 60);
  }
  function reply(obj, status) {
    return Promise.resolve(new Response(JSON.stringify(obj), { status: status || 200, headers: { 'Content-Type': 'application/json' } }));
  }
  function off(msg) { return reply({ error: msg || 'This action is turned off in the public showcase.' }, 403); }
  function fx(path) { return realFetch(R(path), { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error('missing'); return r.json(); }); }
  function getManifest() { return manifest ? Promise.resolve(manifest) : fx('fixtures/manifest.json').then(function (m) { return (manifest = m); }); }
  function body(init) { try { return JSON.parse((init && init.body) || '{}') || {}; } catch (e) { return {}; } }
  function freshUsage(u) {
    var stamp = jget('nx-demo-read', null) || nowIso(4);
    u.last_run = stamp; u.running = false; u.grok_read_pending = false;
    Object.keys(u.apps || {}).forEach(function (n) { u.apps[n].read_at = stamp; u.apps[n].status = 'ok'; });
    return u;
  }
  function patchCard(c) {
    var st = jget('nx-demo-status', {});
    if (c && st[c.pid] != null) { c.status = st[c.pid].status; c.updated = st[c.pid].at; }
    return c;
  }
  function chatFor(pid) { return (jget('nx-demo-chat', {})[pid]) || []; }

  /* ---- images and links built as strings in the page: point them at the bundled files ---- */
  var IMG_RE = /(["'])\/api\/projects\/([A-Z0-9-]+)\/(?:images\/([^\/"'?]+)\/file|marked\/([^"'?]+))(?:\?[^"']*)?\1/g;
  function rewriteStr(s) {
    if (typeof s !== 'string' || s.indexOf('/api/projects/') < 0) return s;
    return s.replace(IMG_RE, function (m, q, pid, img, marked) {
      return q + R('fixtures/projects/' + pid + '/' + (img ? 'images/' + img + '.png' : 'marked/' + marked)) + q;
    });
  }
  function rewriteUrl(u) {
    var m = String(u).match(/^\/api\/projects\/([A-Z0-9-]+)\/(?:images\/([^\/?]+)\/file|marked\/([^?]+))/);
    return m ? R('fixtures/projects/' + m[1] + '/' + (m[2] ? 'images/' + m[2] + '.png' : 'marked/' + m[3])) : u;
  }
  try {
    var d = Object.getOwnPropertyDescriptor(Element.prototype, 'innerHTML');
    Object.defineProperty(Element.prototype, 'innerHTML', { get: d.get, set: function (v) { d.set.call(this, rewriteStr(v)); }, configurable: true });
    var ia = Element.prototype.insertAdjacentHTML;
    Element.prototype.insertAdjacentHTML = function (pos, html) { return ia.call(this, pos, rewriteStr(html)); };
    var sa = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (n, v) { return sa.call(this, n, (n === 'src' || n === 'href') ? rewriteUrl(v) : v); };
    var sd = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
    Object.defineProperty(HTMLImageElement.prototype, 'src', { get: sd.get, set: function (v) { sd.set.call(this, rewriteUrl(v)); }, configurable: true });
  } catch (e) {}

  /* ---- live board stream: nothing to stream in a static showcase ---- */
  function FakeES() { this.readyState = 1; var me = this; setTimeout(function () { if (me.onopen) me.onopen({}); }, 0); }
  FakeES.prototype.addEventListener = function () {}; FakeES.prototype.removeEventListener = function () {}; FakeES.prototype.close = function () { this.readyState = 2; };
  window.EventSource = FakeES;

  function handle(url, init) {
    var method = ((init && init.method) || 'GET').toUpperCase();
    var path = url.pathname, q = url.searchParams, m;
    if (path.indexOf(ROOT_PATH) === 0 && ROOT_PATH !== '/' && path.indexOf(ROOT_PATH + 'api/') === 0) path = '/' + path.slice(ROOT_PATH.length);
    if (path.indexOf('/api/') !== 0) return null;
    if (method === 'GET') {
      var simple = { '/api/config': 'config', '/api/board-rev': 'board-rev', '/api/reload-gen': 'reload-gen', '/api/health': 'health',
        '/api/completed-files': 'completed-files', '/api/board-files': 'board-files', '/api/feed/unread': 'feed-unread' };
      if (simple[path]) return fx('fixtures/' + simple[path] + '.json').then(function (d) { return reply(d); });
      if (path === '/api/board-stream') return reply({ ok: true });
      if (path === '/api/theme') {
        var t = null; try { t = JSON.parse(ls.getItem('nx-demo-theme') || 'null'); } catch (e) {}
        return t ? reply(Object.assign({ ok: true, updated: null }, t)) : fx('fixtures/theme.json').then(function (d) { return reply(d); });
      }
      if (path === '/api/usage' || path === '/api/usage/status') return fx('fixtures/' + (path === '/api/usage' ? 'usage' : 'usage-status') + '.json').then(function (u) { return reply(freshUsage(u)); });
      if (path === '/api/card-order') { var o = jget('nx-demo-order', null); return o ? reply(o) : fx('fixtures/card-order.json').then(function (d) { return reply(d); }); }
      if (path === '/api/projects') return fx('fixtures/projects.json').then(function (a) { return reply(a.map(patchCard)); });
      if (path === '/api/feed') return fx('fixtures/' + (q.get('box') === 'inbox' ? 'feed-inbox' : 'feed') + '.json').then(function (d) { return reply(d); });
      if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)$/))) return fx('fixtures/projects/' + m[1] + '/card.json').then(function (c) { return reply(patchCard(c)); });
      if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/chat$/))) {
        var after = Number(q.get('after') || 0), pid = m[1];
        return fx('fixtures/projects/' + pid + '/chat.json').then(function (a) {
          var all = a.concat(chatFor(pid)); all.forEach(function (x, i) { x.seq = i; });
          return reply(all.filter(function (x) { return x.seq >= after; }));
        });
      }
      if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/(files|file-flags|shopping-list)$/))) return fx('fixtures/projects/' + m[1] + '/' + m[2] + '.json').then(function (d) { return reply(d); });
      if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/images\/([^\/]+)$/))) return fx('fixtures/projects/' + m[1] + '/images/' + m[2] + '.json').then(function (d) { return reply(d); });
      if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/(images\/[^\/]+\/file|marked\/[^\/]+)$/))) return realFetch(rewriteUrl(path), { cache: 'no-store' });
      if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/(preview|file-meta|thumb)$/))) {
        var pid2 = m[1], kind = m[2], rel = q.get('rel') || '';
        return getManifest().then(function (mf) {
          var f = (mf[kind] || {})[pid2 + '|' + rel];
          if (!f) return reply({ error: 'This sample file has no ' + kind + '.' }, 404);
          return kind === 'thumb' ? realFetch(R(f)) : fx(f).then(function (d) { return reply(d); });
        });
      }
      return reply({ error: 'Not part of the showcase.' }, 404);
    }
    // ---- writes: answered in this tab only ----
    var b = body(init);
    if (path === '/api/theme') {
      var rec = { theme: b.theme, ver: Number(b.ver) || Date.now(), updated: nowIso(0) };
      try { ls.setItem('nx-demo-theme', JSON.stringify(rec)); } catch (e) {}
      return reply(Object.assign({ ok: true, accepted: true }, rec));
    }
    if (path === '/api/reload-all') return fx('fixtures/reload-gen.json').then(function (d) { d.bumped = true; return reply(d); });
    if (path === '/api/card-order') {
      if (method === 'DELETE') { ss.removeItem('nx-demo-order'); return reply({ v: 2, updated: null, groups: {}, parked: [] }); }
      var ord = { v: 2, updated: nowIso(0), groups: b.groups || {}, parked: b.parked || [] };
      jset('nx-demo-order', ord); return reply(ord);
    }
    if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/status$/))) {
      var pid3 = m[1], st = jget('nx-demo-status', {});
      return fx('fixtures/projects/' + pid3 + '/card.json').then(function (c) {
        var prev = st[pid3] ? st[pid3].status : c.status;
        if (b.undo && (b.status === c.status || !b.status)) delete st[pid3]; else st[pid3] = { status: b.status || '', at: nowIso(0) };
        jset('nx-demo-status', st);
        return reply({ ok: true, pid: pid3, previous: prev, card: patchCard(c) });
      });
    }
    if ((m = path.match(/^\/api\/projects\/([A-Z0-9-]+)\/chat$/))) {
      var all = jget('nx-demo-chat', {}), pid4 = m[1];
      var msg = { id: 'm-demo' + Date.now().toString(36), ts: nowIso(0), author: b.author || 'owner', kind: 'message', text: String(b.text || '').slice(0, 8000), reply_to: b.reply_to || null, mentions: [], pin_refs: [] };
      if (!msg.text.trim()) return reply({ error: 'Message is empty.' }, 400);
      (all[pid4] = all[pid4] || []).push(msg); jset('nx-demo-chat', all);
      return reply(msg);
    }
    if (path === '/api/refresh' || path === '/api/usage/read') {
      jset('nx-demo-read', nowIso(0));
      return Promise.all(['projects', 'completed-files', 'board-files', 'usage', 'feed-unread'].map(function (k) { return fx('fixtures/' + k + '.json'); }))
        .then(function (r) {
          var u = freshUsage(r[3]);
          if (path === '/api/usage/read') return reply({ ok: true, time: nowIso(0), usage_read: { started: false, running: false }, usage: u });
          return reply({ ok: true, time: nowIso(0), projects: r[0].map(patchCard), completed_files: r[1], board_files: r[2], usage: u,
            usage_read: { started: false, running: false }, feed_scan: { ok: true }, unread: r[4], version: '1.8.11' });
        });
    }
    if (/^\/api\/feed\/(read-all|[^/]+\/(read|mark))$/.test(path)) return reply({ ok: true });
    if (/^\/api\/projects\/[A-Z0-9-]+\/file-flags$/.test(path)) return reply({ ok: true, flags: {} });
    if (/^\/api\/projects\/[A-Z0-9-]+\/images\/[^/]+\/(pins|cloud)$/.test(path)) return off('Pins and image settings are view-only in the public showcase.');
    if (/images|marked-copy/.test(path)) return off('Uploading images is turned off in the public showcase.');
    if (path === '/api/projects' || path === '/api/feed') return off('Creating new items is turned off in the public showcase.');
    return off();
  }

  window.fetch = function (input, init) {
    try {
      var raw = typeof input === 'string' ? input : (input && input.url) || '';
      var url = new URL(raw, location.href);
      if (url.origin === location.origin) {
        if (!init && input && typeof input !== 'string') init = { method: input.method };
        var r = handle(url, init);
        if (r) return r;
      }
    } catch (e) {}
    return realFetch(input, init);
  };

  document.addEventListener('DOMContentLoaded', function () {
    var a = document.getElementById('listeningLink');
    if (a) {
      a.removeAttribute('href'); a.setAttribute('role', 'button'); a.tabIndex = 0;
      a.title = 'Nexus Reader (not included in this showcase)';
      a.addEventListener('click', function (ev) { ev.preventDefault(); if (window.toast) window.toast('The Nexus Reader companion app is not part of this public showcase.'); });
    }
    document.addEventListener('click', function (ev) {
      var l = ev.target.closest && ev.target.closest('a[href*="/open?"], a[href^="open?"]');
      if (l) { ev.preventDefault(); if (window.toast) window.toast('Opening files in desktop apps is turned off in the public showcase.'); }
    }, true);
  });
})();
