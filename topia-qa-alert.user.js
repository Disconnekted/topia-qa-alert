// ==UserScript==
// @name         TOPIA Subject Q&A Alert
// @namespace    topia-qa-alert
// @version      3.3
// @description  Shows a red "N" next to Subject Q&A (교과목문의) in the TOPIA menu while a student message is unread. Checks every 30 seconds.
// @match        https://www.topiaenglishzone.co.kr/*
// @noframes
// @grant        none
// @updateURL    https://raw.githubusercontent.com/Disconnekted/topia-qa-alert/main/topia-qa-alert.user.js
// @downloadURL  https://raw.githubusercontent.com/Disconnekted/topia-qa-alert/main/topia-qa-alert.user.js
// @homepageURL  https://github.com/Disconnekted/topia-qa-alert
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return; // never run inside the hidden helper frame

  // ---- settings ---------------------------------------------------------------
  const CHECK_EVERY_MS = 30 * 1000;
  const API = 'https://front-api.topiaenglishzone.co.kr/v1/t/class/enquiry';
  const K = { unread: 'tqaUnread', lastCheck: 'tqaLastCheck', lock: 'tqaLock' };
  const LABELS = /^(교과목문의|Subject Q&A|수업관리|Class Management)$/i;
  ['tqaSeen', 'tqaLatest'].forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} }); // old versions

  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // ---- the site's own request headers (kept in memory, never stored) -----------
  // TOPIA sends its sign-in pass with every request. We copy the headers from the
  // site's own requests so our light check looks exactly like the page's.
  let headers = null, withCreds = false;
  function hookXHR(win) {
    const P = win.XMLHttpRequest.prototype;
    if (P.__tqaHooked) return;
    P.__tqaHooked = true;
    const open = P.open, setH = P.setRequestHeader, send = P.send;
    P.open = function (m, u) { this.__tqaApi = /front-api\.topiaenglishzone\.co\.kr/.test(String(u)); this.__tqaH = {}; return open.apply(this, arguments); };
    P.setRequestHeader = function (k, v) { if (this.__tqaH) this.__tqaH[k] = v; return setH.apply(this, arguments); };
    P.send = function () {
      if (this.__tqaApi && this.__tqaH && this.__tqaH.Authorization) { headers = this.__tqaH; withCreds = this.withCredentials; }
      return send.apply(this, arguments);
    };
  }
  hookXHR(window);

  // If we don't have the headers yet, open the Q&A page once in a hidden frame and
  // copy them from its first request.
  let helper = null;
  function fetchHeadersViaFrame() {
    return new Promise((resolve) => {
      if (helper) helper.remove();
      helper = document.createElement('iframe');
      helper.setAttribute('aria-hidden', 'true');
      helper.tabIndex = -1;
      helper.style.cssText = 'position:absolute;left:-9999px;top:0;width:1200px;height:800px;visibility:hidden;border:0';
      const campus = location.pathname.split('/')[1] || 'doonsan';
      helper.src = `${location.origin}/${campus}/class/enquiry`;
      helper.addEventListener('load', () => { try { hookXHR(helper.contentWindow); } catch (e) {} });
      document.body.appendChild(helper);
      let tries = 0;
      const poll = setInterval(() => {
        tries++;
        let rows = 0;
        try { hookXHR(helper.contentWindow); rows = helper.contentDocument.querySelectorAll('.tr_body .tbl__row').length; } catch (e) {}
        if (headers || tries >= 40) { clearInterval(poll); helper.remove(); helper = null; resolve(!!headers); return; }
        // The page loaded before our hook: ask it to search again so we see a request.
        if (rows && tries % 3 === 0) {
          try { [...helper.contentDocument.querySelectorAll('button')].find((b) => /^\s*Search\s*$/i.test(b.textContent)).click(); } catch (e) {}
        }
      }, 1000);
    });
  }

  // Ask the server for the list. Returns the unread count, or null if it failed.
  function askServer() {
    return new Promise((resolve) => {
      const x = new XMLHttpRequest();
      x.open('GET', API);
      x.withCredentials = withCreds;
      x.__tqaApi = false; // don't treat our own request as the site's
      for (const k in headers) x.setRequestHeader(k, headers[k]);
      x.timeout = 15000;
      x.onload = () => {
        if (x.status === 401 || x.status === 403) { headers = null; return resolve(null); }
        if (x.status !== 200) return resolve(null);
        try {
          const list = (JSON.parse(x.responseText).data || {}).list || [];
          resolve(list.filter((m) => m.comment && m.isLastCommentChecked === false).length);
        } catch (e) { resolve(null); }
      };
      x.onerror = x.ontimeout = () => resolve(null);
      x.send();
    });
  }

  // ---- the red N ---------------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = '.tqa-n{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;margin-left:6px;border-radius:50%;background:#e02020;color:#fff;font:700 10px/1 Arial,sans-serif;vertical-align:middle;flex:none}';
  document.head.appendChild(style);

  const labelOf = (a) => {
    let s = '';
    for (const n of a.childNodes) if (!(n.classList && n.classList.contains('tqa-n'))) s += n.textContent;
    return s.replace(/\s+/g, ' ').trim();
  };

  let painting = false;
  function paint() {
    painting = true;
    const count = get(K.unread) || 0;
    for (const a of document.querySelectorAll('a')) {
      if (!LABELS.test(labelOf(a))) continue;
      let n = a.querySelector('.tqa-n');
      if (count > 0 && !n) {
        n = document.createElement('span');
        n.className = 'tqa-n'; n.textContent = 'N';
        a.appendChild(n);
      } else if (!count && n) { n.remove(); n = null; }
      if (n) n.title = `${count} unread Q&A message${count === 1 ? '' : 's'}`;
    }
    painting = false;
  }

  function saveCount(c) {
    if (get(K.unread) !== c) set(K.unread, c);
    set(K.lastCheck, Date.now());
    paint();
  }

  // On the Q&A page, TOPIA marks unread rows with the class "noread": read them live.
  const onQAPage = () => /\/class\/enquiry/.test(location.pathname);
  function readCurrentPage() {
    if (!onQAPage()) return;
    const rows = document.querySelectorAll('.tr_body .tbl__row').length;
    if (rows) saveCount(document.querySelectorAll('.tr_body .tbl__row.noread').length);
  }

  // ---- checking (one tab at a time) ------------------------------------------------
  let busy = false;
  async function check() {
    if (busy) return;
    const now = Date.now();
    if (now - (get(K.lastCheck) || 0) < CHECK_EVERY_MS - 1000) return; // checked recently (maybe by another tab)
    const lock = get(K.lock);
    if (lock && now - lock < 50 * 1000) return;                       // another tab is checking
    busy = true; set(K.lock, now);
    try {
      if (!headers) await fetchHeadersViaFrame();
      if (headers) {
        let c = await askServer();
        if (c === null && !headers && await fetchHeadersViaFrame()) c = await askServer(); // pass expired: refresh once
        if (c !== null) saveCount(c);
      }
    } finally {
      localStorage.removeItem(K.lock);
      busy = false;
    }
  }

  // ---- wiring -------------------------------------------------------------------
  let t = null;
  new MutationObserver(() => {
    if (painting || t) return;
    t = setTimeout(() => { t = null; readCurrentPage(); paint(); }, 300);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  window.addEventListener('storage', (e) => { if (e.key === K.unread) paint(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) check(); });

  paint();                          // last known result straight away
  setTimeout(check, 2000);
  setInterval(check, 5000);         // looks often; actually asks the server only every 30 s
})();
