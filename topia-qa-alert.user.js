// ==UserScript==
// @name         TOPIA Subject Q&A Alert
// @namespace    topia-qa-alert
// @version      3.0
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

  const CHECK_EVERY_MIN = 15;
  const SEEN_KEY = 'tqaSeen';
  const EMPTY_TEXT = '메시지'; // "메시지" from "메시지가 없습니다" (no messages)
  const QA_LABEL = /^(교과목문의|Subject Q&A)$/i;
  const PARENT_LABEL = /^(수업관리|Class Management)$/i;

  const T = (el) => (el ? el.innerText.replace(/\s+/g, ' ').trim() : '');
  const onQAPage = () => /\/class\/enquiry/.test(location.pathname);
  const campus = () => (location.pathname.split('/')[1] || 'doonsan');

  function readMessages(doc) {
    const rows = [...doc.querySelectorAll('.tr_body .tbl__row')];
    const msgs = rows.map((r) => {
      const name = T(r.querySelector('.name'));
      const cls = [...r.querySelectorAll('.className')].map(T).join(' / ');
      const subject = T(r.querySelector('.subject'));
      const date = T(r.querySelector('.date'));
      return { key: [name, cls, subject, date].join('|'), has: !!date || (!!subject && !subject.includes(EMPTY_TEXT)) };
    }).filter((m) => m.has).map((m) => m.key);
    return { rowCount: rows.length, msgs };
  }

  const loadSeen = () => { try { return JSON.parse(localStorage.getItem(SEEN_KEY)); } catch (e) { return null; } };
  const saveSeen = (s) => { try { localStorage.setItem(SEEN_KEY, JSON.stringify(s.slice(-2000))); } catch (e) {} };

  // ---- the red N badge ------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `.tqa-n{display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;margin-left:6px;border-radius:50%;background:#e02020;color:#fff;font:700 10px/1 Arial,sans-serif;vertical-align:middle;flex:none}`;
  document.head.appendChild(style);

  let hasNew = false;

  // A link's label, ignoring our own N badge.
  const labelOf = (a) => [...a.childNodes]
    .filter((n) => !(n.classList && n.classList.contains('tqa-n')))
    .map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();

  function findLinks(re) {
    return [...document.querySelectorAll('a')].filter((a) => re.test(labelOf(a)));
  }

  function paintBadges() {
    const targets = [...findLinks(QA_LABEL), ...findLinks(PARENT_LABEL)];
    for (const a of targets) {
      const existing = a.querySelector('.tqa-n');
      if (hasNew && !existing) {
        const n = document.createElement('span');
        n.className = 'tqa-n';
        n.textContent = 'N';
        n.title = 'New Q&A message';
        a.appendChild(n);
      } else if (!hasNew && existing) {
        existing.remove();
      }
    }
  }

  // ---- checking --------------------------------------------------------------
  function evaluate(msgs) {
    let seen = loadSeen();
    if (seen === null) { saveSeen(msgs); seen = msgs; }   // first run: existing messages count as seen
    const s = new Set(seen);
    hasNew = msgs.some((k) => !s.has(k));
    paintBadges();
  }

  // On the Q&A page itself: whatever is shown there counts as seen.
  function markShownAsSeen() {
    if (!onQAPage()) return;
    const { rowCount, msgs } = readMessages(document);
    if (!rowCount) return;
    const seen = loadSeen() || [];
    const merged = [...new Set(seen.concat(msgs))];
    if (merged.length !== seen.length || loadSeen() === null) saveSeen(merged);
  }

  // Load the Q&A page in a hidden frame and read it (same site, same login).
  let frame = null;
  function checkInBackground() {
    if (frame) frame.remove();
    frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:absolute;left:-9999px;top:0;width:1200px;height:800px;visibility:hidden;border:0';
    frame.src = `${location.origin}/${campus()}/class/enquiry?tqa=${Date.now()}`;
    document.body.appendChild(frame);
    let tries = 0;
    const poll = setInterval(() => {
      tries++;
      let doc = null;
      try { doc = frame.contentDocument; } catch (e) {}
      const res = doc ? readMessages(doc) : { rowCount: 0, msgs: [] };
      if (res.rowCount || tries >= 40) {
        clearInterval(poll);
        if (res.rowCount) { markShownAsSeen(); evaluate(res.msgs); }
        setTimeout(() => { if (frame) { frame.remove(); frame = null; } }, 500);
      }
    }, 1000);
  }

  // Keep the badge in place as the site redraws its menu, and clear it on the Q&A page.
  setInterval(() => { markShownAsSeen(); paintBadges(); }, 2000);

  // When you open the Q&A page, the N clears once its list is on screen.
  let lastPath = location.pathname;
  setInterval(() => {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      if (onQAPage()) setTimeout(() => { markShownAsSeen(); hasNew = false; paintBadges(); }, 3000);
    }
  }, 1000);
  if (onQAPage()) setTimeout(() => { markShownAsSeen(); hasNew = false; paintBadges(); }, 3000);

  setTimeout(checkInBackground, 4000);
  setInterval(checkInBackground, CHECK_EVERY_MIN * 60 * 1000);
})();
