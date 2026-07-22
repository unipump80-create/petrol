const API = (window.PETROL_API || '').replace(/\/$/, '');
const API_KEY = window.PETROL_API_KEY || '';
const IVANOVO = [57.0, 40.97];
let map, markers = {}, stations = [], curFuel = '', onlyYes = false;
let userPos = null, swRegistration = null;

function postHeaders() {
  const h = {'Content-Type':'application/json'};
  if (API_KEY) h['X-API-Key'] = API_KEY;
  return h;
}

const STATE_COLOR = { yes:'#2ecc71', queue:'#e67e22', low:'#f1c40f', no:'#e74c3c' };
const STATE_LABEL = { yes:'🟢 есть', queue:'🟠 очередь', low:'🟡 мало', no:'🔴 нет' };
const STATE_BG = { yes:'rgba(46,204,113,.15)', queue:'rgba(230,126,34,.15)',
                   low:'rgba(241,196,15,.15)', no:'rgba(231,76,60,.18)' };
const GRAY = '#8b92a0';

function colorOf(s) {
  if (s?.avail_state) return STATE_COLOR[s.avail_state];
  if (s?.price != null) return '#4f9cff';
  return GRAY;
}

function initMap() {
  if (typeof L === 'undefined') { document.getElementById('map').style.display = 'none'; return; }
  map = L.map('map', { zoomControl:true, attributionControl:false }).setView(IVANOVO, 12);
  var TILE_URLS = [
    'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png',
    'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    'https://tile.openstreetmap.de/{z}/{x}/{y}.png'
  ];
  var urlIdx = 0;
  var tiles = L.tileLayer(TILE_URLS[0], { maxZoom:19, subdomains:'abcd' });
  tiles.on('tileerror', function onErr() {
    if (++urlIdx < TILE_URLS.length) {
      tiles.off('tileerror', onErr);
      tiles.setUrl(TILE_URLS[urlIdx]);
      tiles.once('tileerror', onErr);
    }
  });
  tiles.addTo(map);
  if (navigator.geolocation) {
    navigator.geolocation.getCurrentPosition(p => {
      userPos = [p.coords.latitude, p.coords.longitude];
      L.circleMarker(userPos, { radius:7, color:'#4f9cff', fillColor:'#4f9cff',
        fillOpacity:.9, weight:2 }).addTo(map).bindPopup('Вы здесь');
    }, () => {}, { timeout:5000 });
  }
}

async function loadFuels() {
  try {
    const d = await (await fetch(API + '/prices/summary')).json();
    const chips = document.getElementById('fuelChips');
    const fuels = d.fuels || [];
    const order = ['ai92','ai95','ai98','diesel','gas'];
    fuels.sort((a,b) => order.indexOf(a.fuel_type) - order.indexOf(b.fuel_type));
    const defaultFuel = fuels.find(f => f.fuel_type === 'ai92') ? 'ai92' : '';
    curFuel = defaultFuel;
    chips.innerHTML = '<button class="chip' + (!defaultFuel ? ' active' : '') + '" data-fuel="">все</button>' +
      fuels.map(f => '<button class="chip' + (f.fuel_type===defaultFuel?' active':'') + '" data-fuel="' + f.fuel_type + '">' + f.fuel_name + '</button>').join('');
    chips.querySelectorAll('.chip').forEach(c => c.onclick = () => {
      curFuel = c.dataset.fuel;
      chips.querySelectorAll('.chip').forEach(x => x.classList.toggle('active', x === c));
      loadStations();
    });
  } catch (_) {}
}

async function loadStations() {
  const url = API + '/stations?sort=name' + (curFuel ? '&fuel=' + curFuel : '');
  stations = await (await fetch(url)).json();
  render();
}

function statusBadge(s) {
  if (s.avail_state) {
    return '<span class="sbadge" style="background:' + STATE_BG[s.avail_state] + ';color:' + STATE_COLOR[s.avail_state] + '">' + STATE_LABEL[s.avail_state] + (s.avail_confirmations>1?' · '+s.avail_confirmations:'') + '</span>';
  }
  if (s.price != null) return '<span class="sbadge" style="background:rgba(79,156,255,.15);color:#4f9cff">цена есть</span>';
  return '<span class="sbadge" style="background:rgba(139,146,160,.15);color:var(--gray)">нет данных</span>';
}

function render() {
  if (map) { Object.values(markers).forEach(m => map.removeLayer(m)); }
  markers = {};
  const list = document.getElementById('list');
  const sk = document.getElementById('skeleton');
  if (sk) sk.remove();
  const visible = onlyYes ? stations.filter(s => s.avail_state === 'yes') : stations;
  document.getElementById('count').textContent = visible.length + ' из ' + stations.length + ' АЗС';

  if (!visible.length) { list.innerHTML = '<div class="empty">Нет данных</div>'; return; }

  list.innerHTML = visible.map(s => {
    const c = colorOf(s);
    const price = s.price != null ? s.price.toFixed(2)+' ₽' : '';
    const com = s.comment_count ? '💬 ' + s.comment_count : '';
    return '<div class="row" data-id="' + s.id + '">' +
      '<div class="top">' +
        '<span class="name"><span class="dot" style="background:' + c + '"></span>' + esc(s.name||'АЗС') + '</span>' +
        '<span class="price">' + price + '</span>' +
      '</div>' +
      '<div class="brand">' + esc(s.brand||'') + '</div>' +
      '<div class="addr">' + esc(s.address||'') + '</div>' +
      '<div class="meta">' + statusBadge(s) + ' ' + com + '</div>' +
    '</div>';
  }).join('');

  if (map) visible.forEach(s => {
    if (s.lat == null || s.lon == null) return;
    const c = colorOf(s);
    const icon = L.divIcon({ className:'', iconSize:[18,18],
      html:'<div class="pin" style="background:' + c + '"></div>' });
    const m = L.marker([s.lat, s.lon], { icon }).addTo(map);
    const price = s.price != null ? '<br>' + s.price.toFixed(2) + ' ₽' : '';
    m.bindPopup('<b>' + esc(s.name||'АЗС') + '</b><br>' + esc(s.brand||'') + '<br>' + (STATE_LABEL[s.avail_state]||'нет данных') + price);
    m.on('click', () => openDrawer(s.id));
    markers[s.id] = m;
  });

  list.querySelectorAll('.row').forEach(row => {
    const id = +row.dataset.id;
    row.onclick = () => {
      const s = stations.find(x => x.id === id);
      if (s && s.lat && map) { map.setView([s.lat, s.lon], 15); markers[id]?.openPopup(); }
      openDrawer(id);
    };
  });
}

// ===== Детальная панель + комментарии + отметка статуса =====
async function openDrawer(id) {
  const s = stations.find(x => x.id === id);
  if (!s) return;
  document.getElementById('dName').textContent = s.name || 'АЗС';
  document.getElementById('dAddr').textContent = [s.brand, s.address].filter(Boolean).join(' · ');
  const body = document.getElementById('drawerBody');
  body.innerHTML = '<div class="empty"><span class="spinner"></span></div>';
  document.getElementById('drawer').classList.add('open');

  let detail = {}, comments = [];
  try { detail = await (await fetch(API + '/stations/' + id)).json(); } catch(_) {}
  try { comments = await (await fetch(API + '/community/comments?station_id=' + id)).json(); } catch(_) {}

  const prices = (detail.prices || []);
  const pricesHtml = prices.length
    ? '<div class="prices-grid">' + prices.map(p =>
        '<div class="pcell"><div class="pf">' + esc(p.fuel_name) + '</div><div class="pv">' + p.price.toFixed(2) + ' ₽</div></div>').join('') + '</div>'
    : '<div class="sub" style="color:var(--muted);font-size:13px">Цен нет</div>';

  const markHtml = ['yes','queue','low','no'].map(st =>
    '<button class="markbtn" style="background:' + STATE_COLOR[st] + '" data-mark="' + st + '">' + STATE_LABEL[st] + '</button>').join('');

  const comHtml = comments.length
    ? comments.map(c => '<div class="comment">' +
        '<div class="cauth">' + esc(c.author || (c.source==='gdebenz'?'водитель (ГдеБЕНЗ)':'аноним')) + (c.state?' · '+(STATE_LABEL[c.state]||''):'') + '</div>' +
        '<div class="ctext">' + esc(c.text) + '</div>' +
        '<div class="ctime">' + (c.created_at ? esc(c.created_at.slice(0,16).replace('T',' ')) : '') + '</div>' +
      '</div>').join('')
    : '<div class="sub" style="color:var(--muted);font-size:13px">Пока нет комментариев</div>';

  body.innerHTML =
    '<div class="sect"><h3>Статус — отметить</h3><div class="markbtns">' + markHtml + '</div></div>' +
    '<div class="sect"><h3>Цены</h3>' + pricesHtml + '</div>' +
    '<div class="sect"><h3>Комментарии (' + comments.length + ')</h3><div id="comList">' + comHtml + '</div></div>' +
    '<div class="sect cform">' +
      '<h3>Оставить комментарий</h3>' +
      '<input id="cAuthor" placeholder="Имя (необязательно)" maxlength="40">' +
      '<textarea id="cText" placeholder="Что с топливом на этой АЗС?" rows="3" maxlength="500"></textarea>' +
      '<button id="cSend">Отправить</button>' +
    '</div>';

  body.querySelectorAll('.markbtn').forEach(b => b.onclick = async () => {
    b.disabled = true;
    try {
      await fetch(API + '/community/mark', { method:'POST', headers:postHeaders(),
        body: JSON.stringify({ station_id:id, state:b.dataset.mark }) });
      s.avail_state = b.dataset.mark;
      s.avail_confirmations = (s.avail_confirmations||0) + 1;
      render();
      b.textContent = '✓';
    } catch(_) { b.textContent = '⚠'; }
    setTimeout(() => { b.disabled = false; b.innerHTML = STATE_LABEL[b.dataset.mark]; }, 1200);
  });

  document.getElementById('cSend').onclick = async () => {
    const text = document.getElementById('cText').value.trim();
    if (!text) return;
    const author = document.getElementById('cAuthor').value.trim() || null;
    const btn = document.getElementById('cSend');
    btn.disabled = true; btn.textContent = 'Отправляю…';
    try {
      await fetch(API + '/community/comments', { method:'POST', headers:postHeaders(),
        body: JSON.stringify({ station_id:id, text, author }) });
      s.comment_count = (s.comment_count||0) + 1;
      openDrawer(id);
      loadStations();
    } catch(_) { btn.textContent = '⚠ Ошибка'; btn.disabled = false; }
  };
}
function esc(t){ const d=document.createElement('div'); d.textContent=t||''; return d.innerHTML; }
document.getElementById('drawerClose').onclick = () => document.getElementById('drawer').classList.remove('open');

// ===== Чат-бот =====
const chat = document.getElementById('chat'), chatMsgs = document.getElementById('chatMsgs');
function chatOpen(o){ chat.classList.toggle('open', o); if (o && !chatMsgs.children.length) botSay('Привет! Спросите: «где есть 95 рядом», «где нет ДТ», «сколько стоит 95».'); }
document.getElementById('chatFab').onclick = () => chatOpen(!chat.classList.contains('open'));
document.getElementById('chatClose').onclick = () => chatOpen(false);
function addMsg(text, cls, extraHtml) {
  extraHtml = extraHtml || '';
  const d = document.createElement('div'); d.className = 'msg ' + cls;
  d.innerHTML = esc(text) + extraHtml; chatMsgs.appendChild(d); chatMsgs.scrollTop = chatMsgs.scrollHeight;
}
function botSay(t, extra){ addMsg(t, 'bot', extra || ''); }
async function ask(q) {
  addMsg(q, 'me');
  const typing = document.createElement('div'); typing.className='msg bot'; typing.innerHTML='<span class="spinner"></span>';
  chatMsgs.appendChild(typing); chatMsgs.scrollTop = chatMsgs.scrollHeight;
  try {
    const payload = { message:q };
    if (userPos) { payload.lat = userPos[0]; payload.lon = userPos[1]; }
    const d = await (await fetch(API + '/community/chat', { method:'POST',
      headers:postHeaders(), body:JSON.stringify(payload) })).json();
    typing.remove();
    const sts = (d.stations || []).slice(0,6).map(st => {
      const label = st.state_label || (st.price != null ? st.price.toFixed(2)+' ₽' : '');
      return '<span class="st" data-id="' + st.id + '">📍 ' + esc(st.name||'АЗС') + ' — ' + esc(label) + ' · ' + esc(String(st.dist_km)) + ' км</span>';
    }).join('');
    botSay(d.answer || 'Готово.', sts);
    chatMsgs.querySelectorAll('.st').forEach(el => el.onclick = () => {
      const id = +el.dataset.id; const s = stations.find(x => x.id === id);
      if (s && s.lat && map) { map.setView([s.lat, s.lon], 15); }
      openDrawer(id); chatOpen(false);
    });
  } catch(_) { typing.remove(); botSay('⚠ Не удалось получить ответ.'); }
}
document.getElementById('chatSend').onclick = () => {
  const i = document.getElementById('chatInput'); const q = i.value.trim();
  if (q) { ask(q); i.value=''; }
};
document.getElementById('chatInput').addEventListener('keydown', e => { if (e.key==='Enter') document.getElementById('chatSend').click(); });
document.querySelectorAll('.chips-quick button').forEach(b => b.onclick = () => ask(b.dataset.q));

// ===== Кнопки управления =====
document.getElementById('onlyYes').onclick = function(){ onlyYes = !onlyYes; this.classList.toggle('active', onlyYes); render(); };
document.getElementById('refreshBtn').onclick = async function(){
  this.disabled = true; const t = this.textContent; this.innerHTML = '<span class="spinner"></span> Обновляю…';
  try { await fetch(API + '/stations/refresh', { method:'POST' }).catch(()=>{}); await loadStations();
    this.textContent = '✓ Готово'; }
  catch(_) { this.textContent = '⚠ Ошибка'; }
  setTimeout(() => { this.textContent = t; this.disabled = false; }, 2000);
};

async function loadVersion() {
  try {
    const d = await (await fetch(API + '/version')).json();
    const el = document.getElementById('appVersion');
    const short = d.version.split('+')[0], hash = d.version.split('+')[1];
    el.textContent = hash ? 'v' + short + ' (' + hash.slice(0,7) + ')' : 'v' + d.version;
  } catch(_) {}
}

(async function(){
  try {
    initMap();
    await loadVersion(); await loadFuels(); await loadStations();
  } catch(e) {
    console.error('Init failed:', e);
    document.getElementById('list').innerHTML =
      '<div class="empty">⚠ Не удалось загрузить данные. Обновите страницу.</div>';
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          await reg.update();
          if (reg.waiting) { reg.waiting.postMessage('SKIP_WAITING'); }
          else { await reg.unregister(); }
          const resets = parseInt(sessionStorage.getItem('sw_resets')||'0');
          if (resets < 3) {
            sessionStorage.setItem('sw_resets', String(resets+1));
            setTimeout(() => location.reload(), 1000);
          }
        }
      } catch(_) {}
    }
  }
})();

// ===== PWA-обновление =====
let appVersion = null;
async function checkAppVersion(){ try { return (await (await fetch(API+'/version')).json()).version; } catch(_){ return null; } }
function showUpdateBar(worker, reason){
  reason = reason || 'Доступна новая версия';
  const bar = document.getElementById('updateBar');
  bar.querySelector('span').textContent = '🔄 ' + reason; bar.classList.add('show');
  document.getElementById('updateBtn').onclick = () => { worker.postMessage('SKIP_WAITING'); };
  document.getElementById('updateDismiss').onclick = () => bar.classList.remove('show');
}
document.getElementById('appUpdateBtn').onclick = async function(){
  if (!('serviceWorker' in navigator)) { location.reload(); return; }
  this.disabled = true; const o = this.textContent; this.innerHTML = '<span class="spinner"></span>';
  try {
    const reg = swRegistration || await navigator.serviceWorker.getRegistration();
    if (!reg) { location.reload(); return; }
    await reg.update();
    if (reg.installing) { const i = reg.installing; await new Promise(r => i.addEventListener('statechange', () => { if (i.state==='installed'||i.state==='redundant') r(); })); }
    if (reg.waiting) { reg.waiting.postMessage('SKIP_WAITING'); setTimeout(() => location.reload(), 3000); }
    else { this.textContent = '✓'; setTimeout(() => { this.textContent = o; this.disabled = false; }, 2000); }
  } catch(_) { this.textContent = '⚠'; setTimeout(() => { this.textContent = o; this.disabled = false; }, 2000); }
};
if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      appVersion = await checkAppVersion();
      const reg = await navigator.serviceWorker.register('/sw.js', { updateViaCache:'none' });
      swRegistration = reg;
      if (reg.waiting && navigator.serviceWorker.controller) showUpdateBar(reg.waiting, 'Новая версия готова!');
      reg.addEventListener('updatefound', () => {
        const nw = reg.installing; if (!nw) return;
        nw.addEventListener('statechange', () => { if (nw.state==='installed' && navigator.serviceWorker.controller) showUpdateBar(nw, 'Новая версия загружена'); });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => { if (reloaded) return; reloaded = true; setTimeout(() => location.reload(), 500); });
      reg.update().catch(()=>{});
      setInterval(() => reg.update().catch(()=>{}), 3600000);
      document.addEventListener('visibilitychange', () => { if (document.visibilityState==='visible') reg.update().catch(()=>{}); });
    } catch(_) {}
  });
}
