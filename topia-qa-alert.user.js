// ==UserScript==
// @name         TOPIA Subject Q&A Alert
// @namespace    topia-qa-alert
// @version      3.2
// @description  Shows a red "N" next to Subject Q&A (교과목문의) in the TOPIA menu while a student message is unread. Checks every 15 minutes.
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
  if (window.top !== window.self) return; // never run inside the hidden checker frame

  // ---- settings ---------------------------------------------------------------
  const CHECK_EVERY_MS = 15 * 60 * 1000;
  const FRAME_TIMEOUT_S = 40;
  const K = { unread: 'tqaUnread', lastCheck: 'tqaLastCheck', lock: 'tqaLock' };
  const LABELS = /^(교과목문의|Subject Q&A|수업관리|Class Management)$/i;
  ['tqaSeen', 'tqaLatest'].forEach((k) => { try { localStorage.removeItem(k); } catch (e) {} }); // old versions

  // ---- storage (shared by every TOPIA tab) -------------------------------------
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // ---- reading the Q&A list ----------------------------------------------------
  // TOPIA marks each unread message row with the class "noread".
  function readList(doc) {
    const rows = doc.querySelectorAll('.tr_body .tbl__row');
    return { rowCount: rows.length, unread: doc.querySelectorAll('.tr_body .tbl__row.noread').length };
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
      const n = a.querySelector('.tqa-n');
      if (count > 0 && !n) {
        const b = document.createElement('span');
        b.className = 'tqa-n'; b.textContent = 'N';
        a.appendChild(b);
      } else if (!count && n) n.remove();
      const cur = a.querySelector('.tqa-n');
      if (cur) cur.title = `${count} unread Q&A message${count === 1 ? '' : 's'}`;
    }
    painting = false;
  }

  // On the Q&A page, the list on screen is always the freshest answer.
  const onQAPage = () => /\/class\/enquiry/.test(location.pathname);
  function readCurrentPage() {
    if (!onQAPage()) return;
    const { rowCount, unread } = readList(document);
    if (!rowCount) return;
    if (get(K.unread) !== unread) set(K.unread, unread);
    set(K.lastCheck, Date.now());
  }

  // ---- background check (one tab at a time) ---------------------------------------
  let frame = null;
  function checkNow() {
    const now = Date.now();
    const lock = get(K.lock);
    if (lock && now - lock < (FRAME_TIMEOUT_S + 5) * 1000) return; // another tab is checking
    set(K.lock, now);

    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:absolute;left:-9999px;top:0;width:1200px;height:800px;visibility:hidden;border:0';
    const campus = location.pathname.split('/')[1] || 'doonsan';
    frame.src = `${location.origin}/${campus}/class/enquiry`;
    document.body.appendChild(frame);

    let tries = 0, lastCount = -1;
    const poll = setInterval(() => {
      tries++;
      let res = { rowCount: 0, unread: 0 };
      try { if (frame.contentDocument) res = readList(frame.contentDocument); } catch (e) {}
      const settled = res.rowCount > 0 && res.rowCount === lastCount; // loaded and stopped changing
      lastCount = res.rowCount;
      if (!settled && tries < FRAME_TIMEOUT_S) return;
      clearInterval(poll);
      if (res.rowCount) { set(K.unread, res.unread); set(K.lastCheck, Date.now()); }
      localStorage.removeItem(K.lock);
      frame.remove(); frame = null;
      paint();
    }, 1000);
  }

  function maybeCheck() {
    if (onQAPage()) return; // the page itself is being read live
    const last = get(K.lastCheck) || 0;
    if (Date.now() - last >= CHECK_EVERY_MS) checkNow();
  }

  // ---- wiring -------------------------------------------------------------------
  // Repaint when the site redraws (debounced); on the Q&A page also re-read the list.
  let t = null;
  new MutationObserver(() => {
    if (painting || t) return;
    t = setTimeout(() => { t = null; readCurrentPage(); paint(); }, 300);
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  // Another TOPIA tab updated the count: update this tab too.
  window.addEventListener('storage', (e) => { if (e.key === K.unread) paint(); });

  paint();                                  // show the last known result straight away
  setTimeout(maybeCheck, 3000);
  setInterval(maybeCheck, 60 * 1000);       // every tab looks each minute; only one checks every 15 min
})();
