// ==UserScript==
// @name         TOPIA Subject Q&A Alert
// @namespace    topia-qa-alert
// @version      3.1
// @description  Shows a red "N" next to Subject Q&A (교과목문의) in the TOPIA menu when a student has sent a new message. Checks every 15 minutes.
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
  const K = { seen: 'tqaSeen', latest: 'tqaLatest', lastCheck: 'tqaLastCheck', lock: 'tqaLock' };
  const EMPTY_TEXT = '메시지'; // "메시지" from "메시지가 없습니다" (no messages)
  const LABELS = /^(교과목문의|Subject Q&A|수업관리|Class Management)$/i;

  // ---- storage (shared by every TOPIA tab) -------------------------------------
  const get = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  // ---- reading the Q&A list ----------------------------------------------------
  const txt = (el) => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
  function readMessages(doc) {
    const rows = doc.querySelectorAll('.tr_body .tbl__row');
    const keys = new Set();
    for (const r of rows) {
      const subject = txt(r.querySelector('.subject'));
      const date = txt(r.querySelector('.date'));
      if (!date && (!subject || subject.includes(EMPTY_TEXT))) continue;
      const name = txt(r.querySelector('.name'));
      const cls = [...r.querySelectorAll('.className')].map(txt).join(' / ');
      keys.add([name, cls, subject, date].join('|'));
    }
    return { rowCount: rows.length, msgs: [...keys] };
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

  // New = something in the latest check that isn't in "seen".
  function hasNew() {
    const latest = get(K.latest) || [];
    const seen = new Set(get(K.seen) || []);
    return latest.some((k) => !seen.has(k));
  }

  let painting = false;
  function paint() {
    painting = true;
    const show = hasNew();
    for (const a of document.querySelectorAll('a')) {
      if (!LABELS.test(labelOf(a))) continue;
      const n = a.querySelector('.tqa-n');
      if (show && !n) {
        const b = document.createElement('span');
        b.className = 'tqa-n'; b.textContent = 'N'; b.title = 'New Q&A message';
        a.appendChild(b);
      } else if (!show && n) n.remove();
    }
    painting = false;
  }

  // ---- marking messages as seen --------------------------------------------------
  const onQAPage = () => /\/class\/enquiry/.test(location.pathname);
  function markShownAsSeen() {
    if (!onQAPage()) return;
    const { rowCount, msgs } = readMessages(document);
    if (!rowCount) return;
    const seen = get(K.seen) || [];
    const s = new Set(seen);
    const add = msgs.filter((k) => !s.has(k));
    if (add.length) set(K.seen, seen.concat(add).slice(-2000));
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
      let res = { rowCount: 0, msgs: [] };
      try { if (frame.contentDocument) res = readMessages(frame.contentDocument); } catch (e) {}
      // Wait until the list has loaded and stopped changing for a second.
      const settled = res.rowCount > 0 && res.rowCount === lastCount;
      lastCount = res.rowCount;
      if (!settled && tries < FRAME_TIMEOUT_S) return;
      clearInterval(poll);
      if (res.rowCount) {
        if (get(K.seen) === null) set(K.seen, res.msgs); // first run: existing messages count as seen
        set(K.latest, res.msgs);
        set(K.lastCheck, Date.now());
      }
      localStorage.removeItem(K.lock);
      frame.remove(); frame = null;
      paint();
    }, 1000);
  }

  function maybeCheck() {
    const last = get(K.lastCheck) || 0;
    if (Date.now() - last >= CHECK_EVERY_MS) checkNow();
  }

  // ---- wiring -------------------------------------------------------------------
  // Repaint when the site redraws its menu (debounced).
  let t = null;
  new MutationObserver(() => {
    if (painting || t) return;
    t = setTimeout(() => { t = null; markShownAsSeen(); paint(); }, 300);
  }).observe(document.body, { childList: true, subtree: true });

  // Another TOPIA tab checked or you opened Q&A there: update this tab too.
  window.addEventListener('storage', (e) => { if (e.key === K.seen || e.key === K.latest) paint(); });

  paint();                                  // show the last known result straight away
  setTimeout(maybeCheck, 3000);
  setInterval(maybeCheck, 60 * 1000);       // every tab looks each minute; only one checks every 15 min
})();
