// fun: split out of main.js (owner request 38); shared helpers and state come from main.js
import { $, $$, I, api, car, chip, esc, garage, h, ic, me, money, openModal, openTab, panel, state, store, toast } from '../main.js';
import { clipperBlock } from './shopping.js';

// ================================================================ fun stuff (play money, owner request 36)
// Bot blackjack: the server deals, keeps the shoe and the dealer's hole card, and pays out (fun.py); this only draws it.
export const canBlackjack = () => !!me && (me.admin || (me.perms || []).includes('fun.blackjack'));
const FUN = {};   // last answer from /api/fun, cards on the table, claim time (not in the tab: tabs are saved to localStorage)
export function openFun() { openTab({ id: 'fun', type: 'fun', title: 'Fun stuff' }); }
const SUIT = {
  S: '<path d="M12 2.5C9.2 6.3 3.5 9.6 3.5 14a4.3 4.3 0 0 0 7.3 3.1L9.7 21.5h4.6l-1.1-4.4A4.3 4.3 0 0 0 20.5 14c0-4.4-5.7-7.7-8.5-11.5z"/>',
  H: '<path d="M12 21C8.8 18.3 2.5 13.9 2.5 8.7 2.5 5.8 4.7 3.5 7.4 3.5c2 0 3.6 1.2 4.6 2.9 1-1.7 2.6-2.9 4.6-2.9 2.7 0 4.9 2.3 4.9 5.2 0 5.2-6.3 9.6-9.5 12.3z"/>',
  D: '<path d="M12 2 20 12 12 22 4 12z"/>',
  C: '<circle cx="12" cy="7" r="4.2"/><circle cx="6.8" cy="13.8" r="4.2"/><circle cx="17.2" cy="13.8" r="4.2"/><path d="M11 12h2l1.5 9.5h-5z"/>',
};
const fb = (n) => Number(n || 0).toLocaleString();
function bjCard(c, cls = '', delay = 0) {
  const st = delay ? ` style="animation-delay:${delay}s"` : '';
  if (!/^[A2-9TJQK][SHDC]$/.test(c)) return `<div class="bj-card back ${cls}"${st}></div>`;
  const r = c[0] === 'T' ? '10' : c[0], red = 'HD'.includes(c[1]);
  return `<div class="bj-card ${red ? 'red' : ''} ${cls}"${st}><span class="bj-r">${r}</span><svg class="bj-suit" viewBox="0 0 24 24">${SUIT[c[1]]}</svg><span class="bj-r bj-r2">${r}</span></div>`;
}
const BJ_RES = { blackjack: 'Blackjack', win: 'Win', push: 'Push', lose: 'Lose', bust: 'Bust' };
export async function renderFun(el, t) {
  const head = '<h1>Fun stuff</h1><p class="small faint" style="margin:0 0 8px">Funnybucks are play money. They can\'t be bought, cashed out or swapped for anything.</p>';
  if (!canBlackjack()) {
    el.innerHTML = `<div class="hist fun">${head}<p>Bot blackjack needs the <b>Blackjack</b> role. Ask an admin to give it to you (your name › Accounts).</p></div>`;
    return;
  }
  if (FUN.data) drawFun(el, t); else el.innerHTML = `<div class="hist fun">${head}<p class="faint">Shuffling…</p></div>`;
  try {
    took(await api('/api/fun'));   // fresh each time: the balance may have moved on another device
  } catch (e) { if (!FUN.data) el.innerHTML = `<div class="hist fun">${head}<p class="err">${esc(e.message)}</p></div>`; return; }
  if (state.active === t.id) drawFun(el, t, true);
}
/** an answer from the server; under 1,000 the hourly 100 comes in by itself (fun.py _auto) */
function took(d) {
  FUN.data = d;
  FUN.claimAt = Date.now() + d.claimIn * 1000;
  if (d.collected) toast(`${fb(d.collected)} free funnybucks came in`);
}
function drawFun(el, t, quiet) {
  const d = FUN.data, g = d.game, st = d.stats || {};
  const live = !!g && !g.over;
  const before = FUN.shown;   // cards already on the table last time: only new ones slide in
  const now = new Set();
  let n = 0;
  const card = (key, c) => {
    const k = key + ':' + c;
    now.add(k);
    const fresh = before && !before.has(k) && !quiet;
    return bjCard(c, fresh ? 'deal' : '', fresh ? 0.05 + 0.16 * n++ : 0);
  };
  // the order cards come off the shoe: the deal alternates player / dealer, later cards go hand by hand, the dealer's last
  let cardsP = g ? g.hands.map(() => []) : [], cardsD = [];
  if (g) {
    const order = [];
    const maxJ = Math.max(...g.hands.map(x => x.cards.length), g.dealer.length);
    for (let j = 0; j < 2; j++) { g.hands.forEach((x, i) => x.cards[j] && order.push(['p', i, j])); if (g.dealer[j]) order.push(['d', 0, j]); }
    for (let j = 2; j < maxJ; j++) g.hands.forEach((x, i) => x.cards[j] && order.push(['p', i, j]));
    for (let j = 2; j < g.dealer.length; j++) order.push(['d', 0, j]);
    const out = {};
    for (const [w, i, j] of order) out[`${w}${i}-${j}`] = card(`${w}${i}-${j}`, w === 'd' ? g.dealer[j] : g.hands[i].cards[j]);
    cardsP = g.hands.map((x, i) => x.cards.map((c, j) => out[`p${i}-${j}`]).join(''));
    cardsD = g.dealer.map((c, j) => out[`d0-${j}`]).join('');
  }
  FUN.shown = now;
  const msgDelay = n ? (0.05 + 0.16 * n).toFixed(2) : 0;
  const val = (v, soft) => `${soft && v < 21 ? 'soft ' : ''}${v}`;
  const hand = g?.hands[g.cur];
  const bet = Math.max(1, Math.min(store.get('bjBet', 10), Math.max(1, d.balance)));
  const claimTxt = () => {
    const s = Math.max(0, Math.round((FUN.claimAt - Date.now()) / 1000));
    if (!s && d.auto) return `Next ${d.claim} on its way…`;
    return s ? `Next ${d.claim} in ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `Claim ${d.claim} funnybucks`;
  };
  const result = g?.over ? (g.net > 0 ? `You win ${fb(g.net)} funnybucks` : g.net < 0 ? `Dealer bot takes ${fb(-g.net)}` : 'Push: your bet comes back') : '';
  el.innerHTML = `<div class="hist fun">
    <h1>Fun stuff</h1>
    <p class="small faint" style="margin:0 0 8px">Funnybucks are play money. They can't be bought, cashed out or swapped for anything.</p>
    <div class="shop-summary">
      <div class="stat total"><b>${fb(d.balance)}</b><span>funnybucks</span></div>
      <div class="stat"><b>${fb(st.hands)}</b><span>hands played</span></div>
      <div class="stat"><b>${fb(st.wins)} / ${fb(st.losses)} / ${fb(st.pushes)}</b><span>won / lost / push</span></div>
      <div class="stat"><b>${fb(st.blackjacks)}</b><span>blackjacks</span></div>
      <div class="stat"><b>${fb(st.best)}</b><span>best round</span></div>
      <div class="fun-claim"><button class="btn ${FUN.claimAt <= Date.now() && !d.auto ? 'primary' : ''}" id="fun-claim" ${FUN.claimAt > Date.now() || d.auto ? 'disabled' : ''}>${ic('clock')}<span class="fc-t">${claimTxt()}</span></button>
        <span class="small faint">${d.auto ? `${d.claim} free every hour, by itself until you're back at ${fb(d.autoBelow)}` : `${d.claim} free every hour: click to claim`}</span></div>
    </div>
    <div class="pj-sec-h">${ic('cards')}Bot blackjack</div>
    <div class="bj-table">
      <div class="bj-side">
        <div class="bj-who">Dealer bot ${g ? `<span class="bj-val">${g.over ? val(g.dealerValue, g.dealerSoft) + (g.dealerValue > 21 ? ' · bust' : g.dealer.length === 2 && g.dealerValue === 21 ? ' · blackjack' : '') : val(g.dealerValue, g.dealerSoft) + ' showing'}</span>` : ''}</div>
        <div class="bj-cards">${g ? cardsD : '<div class="bj-card slot"></div><div class="bj-card slot"></div>'}</div>
      </div>
      <div class="bj-msg ${g?.over ? (g.net > 0 ? 'good' : g.net < 0 ? 'bad' : '') : ''}" style="animation-delay:${msgDelay}s">${g?.over ? esc(result) : live ? (g.hands.length > 1 ? `Hand ${g.cur + 1} of ${g.hands.length}` : 'Your move') : 'Place a bet and deal'}</div>
      <div class="bj-hands">${g ? g.hands.map((x, i) => `<div class="bj-side ${live && i === g.cur && g.hands.length > 1 ? 'cur' : ''}">
          <div class="bj-cards">${cardsP[i]}</div>
          <div class="bj-who">${g.hands.length > 1 ? `Hand ${i + 1} · ` : 'You · '}<span class="bj-val">${val(x.value, x.soft)}</span>
            <span class="bj-bet">${fb(x.bet)}${x.doubled ? ' (doubled)' : ''}</span>
            ${x.result ? `<span class="bj-res r-${esc(x.result)}" style="animation-delay:${msgDelay}s">${BJ_RES[x.result] || ''}${x.win ? ` ${x.win > 0 ? '+' : '−'}${fb(Math.abs(x.win))}` : ''}</span>` : ''}</div>
        </div>`).join('') : '<div class="bj-side"><div class="bj-cards"><div class="bj-card slot"></div><div class="bj-card slot"></div></div><div class="bj-who">You</div></div>'}</div>
    </div>
    <div class="bj-ctl">${live
      ? ['hit', 'stand', 'double', 'split'].map(a => `<button class="btn ${a === 'hit' ? 'primary' : ''}" data-bj="${a}" ${hand.can.includes(a) ? '' : 'disabled'}>${{ hit: 'Hit', stand: 'Stand', double: `Double (+${fb(hand.bet)})`, split: `Split (+${fb(hand.bet)})` }[a]}</button>`).join('')
      : d.balance > 0
        ? `<label class="small">Bet <input class="field" id="bj-bet" type="number" min="1" max="${d.balance}" step="1" value="${bet}"></label>
           ${[5, 25, 100, 500].filter(x => x <= d.balance).map(x => `<button class="btn sm" data-chip="${x}">${x}</button>`).join('')}
           <button class="btn sm" data-chip="half">½</button><button class="btn sm" data-chip="all">All in</button>
           <button class="btn primary" id="bj-deal">${g ? 'Deal again' : 'Deal'}</button>`
        : `<span class="faint">Out of funnybucks. The next ${d.claim} comes in when the timer runs out.</span>`}</div>
    ${(d.board || []).length ? `<div class="pj-sec-h" style="margin-top:18px">${ic('target')}Leaderboard</div>
    <table class="oem bj-board"><tr class="bj-bh"><td>#</td><td>Player</td><td class="pr">Funnybucks</td><td class="pr">Hands</td><td class="pr">Win %</td></tr>
      ${d.board.map((r, i) => `<tr class="${r.user === me.user ? 'me' : ''}"><td class="pr">${i + 1}</td><td>${esc(r.display || r.user)}${r.user === me.user ? ' <span class="faint">(you)</span>' : ''}</td>
        <td class="pr">${fb(r.balance)}</td><td class="pr">${fb(r.hands)}</td><td class="pr">${r.winPct == null ? '–' : esc(r.winPct.toFixed(1)) + '%'}</td></tr>`).join('')}</table>
    <p class="small faint" style="margin:4px 0 0">Everyone with the Blackjack role, richest first. Win % = hands won (blackjacks count) out of hands played; pushes count as played.</p>` : ''}
    <p class="small faint" style="margin-top:14px">Six decks, reshuffled when the shoe runs low. Dealer bot stands on soft 17 and checks for blackjack with an ace or a ten showing.
      Blackjack pays 3:2. Double on any first two cards, split a pair once (split aces get one card each). No insurance.</p>
  </div>`;
  const busy = (on) => $$('.bj-ctl button, #fun-claim', el).forEach(b => { b.disabled = on || b.dataset.off === '1'; });
  const go = async (url, body) => {
    busy(true);
    try {
      took(await api(url, { method: 'POST', body }));
    } catch (e) { toast(e.message); }
    if (state.active === t.id) drawFun(el, t);
  };
  $$('[data-bj]', el).forEach(b => { if (b.disabled) b.dataset.off = '1'; b.onclick = () => go('/api/fun/blackjack', { action: b.dataset.bj }); });
  const betIn = $('#bj-bet', el);
  const setBet = (v) => { v = Math.max(1, Math.min(Math.floor(v) || 1, d.balance)); betIn.value = v; store.set('bjBet', v); };
  if (betIn) {
    betIn.onchange = () => setBet(+betIn.value);
    betIn.oninput = () => { if (+betIn.value >= 1) store.set('bjBet', Math.floor(+betIn.value)); };   // a redraw keeps what's typed
    betIn.onkeydown = (e) => { if (e.key === 'Enter') { setBet(+betIn.value); $('#bj-deal', el).click(); } };
    $$('[data-chip]', el).forEach(b => { b.onclick = () => setBet(b.dataset.chip === 'all' ? d.balance : b.dataset.chip === 'half' ? Math.floor(d.balance / 2) : +b.dataset.chip); });
    $('#bj-deal', el).onclick = () => { setBet(+betIn.value); FUN.shown = new Set(); go('/api/fun/blackjack', { action: 'deal', bet: +betIn.value }); };
  }
  const cb = $('#fun-claim', el);
  if (cb.disabled) cb.dataset.off = '1';
  cb.onclick = () => go('/api/fun/claim');
  clearInterval(drawFun.timer);
  if (FUN.claimAt > Date.now() || d.auto) {
    drawFun.timer = setInterval(() => {
      if (!document.contains(cb)) return clearInterval(drawFun.timer);
      $('.fc-t', cb).textContent = claimTxt();
      if (FUN.claimAt > Date.now() - (d.auto ? 1000 : 0)) return;   // a second's grace: the server's clock says when it's in
      if (!d.auto) { clearInterval(drawFun.timer); drawFun(el, t, true); return; }
      if (document.hidden || $$('.bj-ctl button', el).every(b => b.disabled) && d.balance) return;   // a hand is being played: right after it
      clearInterval(drawFun.timer);
      api('/api/fun').then(took, () => { FUN.claimAt = Date.now() + 30000; }).then(() => { if (state.active !== t.id || !document.contains(cb)) return; const typing = document.activeElement === betIn; drawFun(el, t, true); if (typing) $('#bj-bet', el)?.focus(); });
    }, 1000);
  }
}

export function showShortcuts() {
  openModal('Keyboard shortcuts', `<table class="oem" style="font-size:12px">${[
    ['/ or Ctrl K', 'Search, or go to any page or board'], ['T / N', 'Hide or show the left / properties panel'], ['X', 'X-ray body panels'], ['E', 'Explode'], ['I or numpad /', 'Isolate selected part'],
    ['F', 'Frame selected part'], ['Home', 'Frame whole car'], ['1 / Ctrl 1', 'Front / back view'], ['3 / Ctrl 3', 'Passenger / driver side view'], ['7 / Ctrl 7', 'Top / bottom view'],
    ['Esc', 'Deselect / close'], ['Click', 'Select a part'], ['Double-click', 'Zoom to part'], ['Left drag', 'Orbit'], ['Right drag', 'Pan'], ['Wheel', 'Zoom'],
  ].map(([k, v]) => `<tr><td style="width:110px"><span class="kbd">${k}</span></td><td>${v}</td></tr>`).join('')}</table>`, true);
}
export function showClipperHelp() {
  openModal('Browser clipper', `${clipperBlock()}<p class="small" style="margin-top:10px">Amazon and Harbor Freight block automated lookups, so the app can't fetch their catalogs the way it does RockAuto. The clipper works from <b>your</b> browser while you shop: it reads the product name, price, picture and link from the page you're on and sends it to this garage.</p>`, true);
}
export function showPhoneHelp() {
  const link = location.origin + '/clip.html?url=';
  openModal('Send links from your phone', `
    <p class="small" style="margin-top:0">Share a product page from your phone's browser straight to a car's shopping list. Peeg reads the link
      (name, price, picture, part type) the same way as a link pasted into the shopping list, and you pick the car and part.</p>
    <h4 class="ph-h">Android (Chrome)</h4>
    <ol class="small ph-ol">
      <li>Open this site in Chrome and sign in.</li>
      <li>Menu <b>⋮</b> › <b>Add to Home screen</b> › <b>Install</b> (or <b>Install app</b>).</li>
      <li>On any product page: <b>Share</b> › <b>Peeg</b>. (If it's not in the list, tap <b>More</b> or open the installed app once first.)</li></ol>
    <h4 class="ph-h">iPhone / iPad (Shortcuts app)</h4>
    <p class="small">iOS doesn't let websites join the Share menu, so a two-step shortcut does it:</p>
    <ol class="small ph-ol">
      <li>Shortcuts › <b>+</b> › name it “Send to Peeg”. In its settings (ⓘ) turn on <b>Show in Share Sheet</b> and set it to receive <b>URLs</b> and <b>Safari web pages</b>.</li>
      <li>Add <b>URL Encode</b> (input: Shortcut Input).</li>
      <li>Add <b>URL</b> with this text, then insert the <i>URL Encoded Text</i> variable at the end:
        <div class="row" style="margin:6px 0;flex-wrap:nowrap"><input class="field mono" id="ph-link" readonly value="${esc(link)}" style="flex:1;min-width:0;font-size:12px"><button class="btn" id="ph-copy">Copy</button></div></li>
      <li>Add <b>Open URLs</b>.</li>
      <li>On any product page: <b>Share</b> › <b>Send to Peeg</b>. Optional: Safari › Share › <b>Add to Home Screen</b> gives Peeg its own icon.</li></ol>
    <p class="small">On a computer, use the <a href="#" id="ph-clip">browser clipper</a> bookmark instead; it also works on sites that block lookups (Amazon, Harbor Freight, Summit).</p>`, true);
  $('#ph-copy').onclick = async () => { const i = $('#ph-link'); i.select(); try { await navigator.clipboard.writeText(i.value); } catch { document.execCommand('copy'); } $('#ph-copy').textContent = 'Copied'; };
  $('#ph-clip').onclick = (e) => { e.preventDefault(); showClipperHelp(); };
}
