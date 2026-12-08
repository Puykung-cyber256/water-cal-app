// ============================================================
// app.js — คำนวณน้ำงานวิ่ง v4
// state + calc engine + render + save/load + export + ice tank
// ============================================================
'use strict';

// ════ State ══════════════════════════════════════════════════
let dists = [{ id: 'd0', label: 'ระยะ 1', km: 0, runners: 0 }];
let checkpoints = [];
let cpIdCnt = 1;
let lastPoints = [];
let currentJobName = '';
let cupMode = 'volume'; // 'volume' | 'cuponly'

// ════ Utils ══════════════════════════════════════════════════
function esc(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function toInt(v, def){ const n = Math.floor(+v); return isFinite(n) && n >= 0 ? n : (def||0); }
function toNum(v, def){ const n = +v; return isFinite(n) && n >= 0 ? n : (def||0); }
function $(id){ return document.getElementById(id); }
function fmt(n){ return Math.round(n).toLocaleString('en-US'); }
function fmtKm(km){ const n = +km; if (!isFinite(n) || n <= 0) return ''; return (Number.isInteger(n) ? n : +n.toFixed(2)) + 'K'; }

// ════ Debounced calc (fast + stable) ═════════════════════════
let _calcRaf = null, _calcTimer = null;
function scheduleCalc(){
  clearTimeout(_calcTimer);
  _calcTimer = setTimeout(() => {
    if (_calcRaf) cancelAnimationFrame(_calcRaf);
    _calcRaf = requestAnimationFrame(calc);
  }, 90);
}

// ════ Populate selects ═══════════════════════════════════════
function initSelects(){
  $('cup-size').innerHTML = CUP_SIZES.map(c => `<option value="${c.ml}">${c.label}</option>`).join('');
  $('water-type').innerHTML = Object.entries(WATER_PRESETS).map(([k,v]) =>
    `<option value="${k}">${v.ml>=1000?(v.ml/1000)+'L':v.ml+'ml'} — ${v.bpp} ขวด/แพ็ค${k==='custom'?' (กำหนดเอง)':''}</option>`).join('');
  $('elec-type').innerHTML = Object.entries(ELEC_PRESETS).map(([k,v]) =>
    `<option value="${k}">${v.label}${k==='custom'?' (กำหนดเอง)':''}</option>`).join('');
  $('cup-size').value = '180';
}

// ════ Buffer / mode controls ═════════════════════════════════
function setGBuf(el){
  document.querySelectorAll('#buf-chips .buf-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  $('gbuf').value = el.dataset.val;
  calc();
}
function setCupBuf(el){
  document.querySelectorAll('#cup-buf-chips .buf-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  $('cupbuf').value = el.dataset.val;
  calc();
}
function setCupMode(mode){
  cupMode = mode;
  document.querySelectorAll('.cupmode-opt').forEach(o => o.classList.toggle('sel', o.dataset.mode === mode));
  const r = document.querySelector(`input[name=cupmode][value="${mode}"]`); if (r) r.checked = true;
  calc();
}

// ════ Preset handlers ════════════════════════════════════════
function onWaterTypeChange(){
  const p = WATER_PRESETS[$('water-type').value];
  if (p){ $('water-cpb').value = p.cpb; $('water-bpp').value = p.bpp; }
  calc();
}
function onElecTypeChange(){
  const p = ELEC_PRESETS[$('elec-type').value];
  if (p){ $('elec-cpb').value = p.cpb; $('elec-bpp').value = p.bpp; }
  calc();
}
function updateNotes(wLabel, eLabel){
  const wCPB = toInt($('water-cpb').value,10), wBPP = toInt($('water-bpp').value,6);
  const eCPB = toInt($('elec-cpb').value,2), eBPP = toInt($('elec-bpp').value,24);
  $('water-note').textContent = `📐 ${wLabel} · ${wCPB} แก้ว/ขวด · ${wBPP} ขวด/แพ็ค` + (cupMode==='volume'?' · โหมดปริมาณจริงคิดจากขนาดขวด':'');
  $('elec-note').textContent = `📐 ${eLabel} · ${eCPB} แก้ว/ขวด · ${eBPP} ขวด/แพ็ค`;
  $('th-wb').textContent = `ขวด(${wLabel})`;
  $('th-wp').textContent = `แพ็ค(${wLabel})`;
  $('th-eb').textContent = `ขวด(${eLabel})`;
  $('th-ep').textContent = `แพ็ค(${eLabel})`;
}

// ════ Dist CRUD ══════════════════════════════════════════════
function addDist(){
  dists.push({ id: 'd' + Date.now(), label: 'ระยะ ' + (dists.length + 1), km: 10, runners: 100 });
  renderDists(); renderCPs(); calc();
}
function removeDist(id){
  if (dists.length <= 1) return;
  dists = dists.filter(d => d.id !== id);
  checkpoints.forEach(cp => cp.distIds = cp.distIds.filter(x => x !== id));
  renderDists(); renderCPs(); calc();
}
function distEdit(i, field, val){
  const d = dists[i]; if (!d) return;
  if (field === 'label'){
    d.label = val;
    document.querySelectorAll('.dcl-' + d.id).forEach(el => el.textContent = val || '—');
  } else if (field === 'km'){
    d.km = toNum(val, 0);
    document.querySelectorAll('.dkm-' + d.id).forEach(el => el.textContent = d.km > 0 ? ' · ' + fmtKm(d.km) : '');
  } else {
    d[field] = toInt(val, 0);
    document.querySelectorAll('.drn-' + d.id).forEach(el => el.textContent = '(' + fmt(d.runners) + ')');
  }
  scheduleCalc();
}
function renderDists(){
  $('dist-list').innerHTML = dists.map((d,i) => `
    <div class="dist-item">
      <div class="dist-header">
        <span class="dist-dot" style="background:${DIST_COLORS[i%DIST_COLORS.length]}"></span>
        <input class="dist-name-inp" type="text" value="${esc(d.label)}" maxlength="10"
          oninput="distEdit(${i},'label',this.value)">
        <span class="inp-lbl">กม.</span>
        <input class="dist-km-inp" type="number" value="${d.km}" min="0" max="500" inputmode="numeric"
          oninput="distEdit(${i},'km',this.value)">
        <button class="btn-del" onclick="removeDist('${d.id}')" title="ลบระยะ">✕</button>
      </div>
      <div class="dist-row2">
        <span class="inp-lbl">นักวิ่ง</span>
        <input class="dist-runners-inp" type="number" value="${d.runners}" min="0" max="999999" inputmode="numeric"
          oninput="distEdit(${i},'runners',this.value)">
        <span class="inp-lbl">คน</span>
      </div>
    </div>`).join('');
}

// ════ CP CRUD ════════════════════════════════════════════════
function addCP(){
  checkpoints.push({ id: 'cp_' + Date.now() + '_' + (cpIdCnt++), name: 'จุดน้ำใหม่', km: '',
    distIds: dists.map(d => d.id), hasElec: false, hasFruit: false, hasGel: false,
    gelQty: -1, tables: 1, waste: 1, bins: 1, trays: 0, open: true });
  renderCPs(); calc();
}
function removeCP(id){ checkpoints = checkpoints.filter(c => c.id !== id); renderCPs(); calc(); }
function toggleCP(id){
  const cp = checkpoints.find(c => c.id === id); if (!cp) return;
  cp.open = !cp.open;
  const item = $('cpi-' + id);
  if (item){
    item.querySelector('.cp-detail').classList.toggle('open', cp.open);
    item.querySelector('.cp-arrow').classList.toggle('open', cp.open);
  }
}
function cpEdit(id, field, val){
  const cp = checkpoints.find(c => c.id === id); if (!cp) return;
  if (field === 'name') cp.name = val;
  else if (field === 'km') cp.km = (val === '' ? '' : toNum(val, ''));
  else cp[field] = toInt(val, 0);
  scheduleCalc();
}
function cpToggleSvc(id, field, checked){
  const cp = checkpoints.find(c => c.id === id); if (!cp) return;
  cp[field] = checked;
  // re-render just this one card (keeps focus elsewhere; toggles have no text focus)
  const item = $('cpi-' + id);
  if (item){
    const idx = checkpoints.indexOf(cp);
    const wrap = document.createElement('div');
    wrap.innerHTML = renderCPItem(cp, idx);
    item.replaceWith(wrap.firstElementChild);
  }
  calc();
}
function cpToggleDist(id, distId, checked){
  const cp = checkpoints.find(c => c.id === id); if (!cp) return;
  if (checked){ if (!cp.distIds.includes(distId)) cp.distIds.push(distId); }
  else cp.distIds = cp.distIds.filter(x => x !== distId);
  const lbl = document.querySelector(`#cpi-${id} .distchk-${distId}`);
  if (lbl) lbl.classList.toggle('checked', checked);
  calc();
}
function renderCPItem(cp, i){
  const hasFruitG = $('has-fruit').checked;
  const distChecks = dists.map((d,di) => `
    <label class="dist-check distchk-${d.id} ${cp.distIds.includes(d.id)?'checked':''}">
      <input type="checkbox" ${cp.distIds.includes(d.id)?'checked':''}
        onchange="cpToggleDist('${cp.id}','${d.id}',this.checked)">
      <span style="color:${DIST_COLORS[di%DIST_COLORS.length]};font-weight:600" class="dcl-${d.id}">${esc(d.label)}</span>
      <span style="color:var(--sea);font-size:11px;font-family:var(--mono)" class="dkm-${d.id}">${d.km>0?' · '+fmtKm(d.km):''}</span>
      <span style="color:var(--text3);font-size:11px" class="drn-${d.id}">(${fmt(d.runners)})</span>
    </label>`).join('');
  const tags = [
    '<span class="cp-tag ct-w">น้ำ</span>',
    cp.hasElec ? '<span class="cp-tag ct-e">เกลือแร่</span>' : '',
    (hasFruitG && cp.hasFruit) ? '<span class="cp-tag ct-f">ผลไม้</span>' : '',
    cp.hasGel ? '<span class="cp-tag ct-g">Gel</span>' : '',
  ].filter(Boolean).join('');
  const supply = (icon,lbl,field,unit,max,dim) => `
    <div class="cp-supply-item ${dim?'cp-supply-dim':''}">
      <span class="cp-supply-icon">${icon}</span>
      <span class="cp-supply-lbl">${lbl}</span>
      <input class="num-inp cp-supply-inp" type="number" value="${cp[field]??0}" min="0" max="${max}" inputmode="numeric"
        onclick="event.stopPropagation()" oninput="cpEdit('${cp.id}','${field}',this.value)"${dim?' style="opacity:.4"':''}>
      <span class="cp-supply-unit">${unit}</span>
    </div>`;
  return `<div class="cp-item" id="cpi-${cp.id}">
    <div class="cp-top" onclick="toggleCP('${cp.id}')">
      <span class="cp-num">${String(i+1).padStart(2,'0')}</span>
      <input class="cp-name-inp" type="text" value="${esc(cp.name)}" placeholder="ชื่อจุด" maxlength="40"
        oninput="cpEdit('${cp.id}','name',this.value)" onclick="event.stopPropagation()">
      <span class="inp-lbl">กม.</span>
      <input class="cp-km-inp" type="number" value="${cp.km}" placeholder="—" min="0" max="500" inputmode="decimal"
        oninput="cpEdit('${cp.id}','km',this.value)" onclick="event.stopPropagation()">
      <div class="cp-tags">${tags}</div>
      <span class="cp-arrow ${cp.open?'open':''}">▾</span>
      <button class="cp-del" onclick="removeCP('${cp.id}');event.stopPropagation()" title="ลบจุด">✕</button>
    </div>
    <div class="cp-detail ${cp.open?'open':''}" onclick="event.stopPropagation()">
      <div class="cp-detail-grid">
        <div>
          <div class="cd-label">ระยะที่ผ่านจุดนี้</div>
          <div class="dist-checks">${distChecks}</div>
        </div>
        <div>
          <div class="cd-label">บริการ</div>
          <div class="svc-toggle">
            <label class="toggle-sw"><input type="checkbox" ${cp.hasElec?'checked':''} onchange="cpToggleSvc('${cp.id}','hasElec',this.checked)"><span class="slider"></span></label>
            <span>มีเกลือแร่</span>
          </div>
          <div class="svc-toggle">
            <label class="toggle-sw"><input type="checkbox" ${cp.hasFruit?'checked':''} onchange="cpToggleSvc('${cp.id}','hasFruit',this.checked)"><span class="slider"></span></label>
            <span>มีผลไม้ ${!hasFruitG?'<small style="color:var(--text3)">(ปิดในงาน)</small>':''}</span>
          </div>
          <div class="svc-toggle">
            <label class="toggle-sw"><input type="checkbox" ${cp.hasGel?'checked':''} onchange="cpToggleSvc('${cp.id}','hasGel',this.checked)"><span class="slider"></span></label>
            <span>มี Gel</span>
          </div>
          <div class="cp-supply-grid">
            ${supply('🪑','โต๊ะ','tables','ตัว',30,false)}
            ${supply('🗑️','ถุงขยะ','waste','แพ็ค',20,false)}
            ${supply('🪣','ถังขยะ','bins','ใบ',20,false)}
            ${supply('🍽️','ถาด+มีด','trays','ชุด',20,!(hasFruitG&&cp.hasFruit))}
          </div>
          ${cp.hasGel ? `
          <div class="cp-supply-item" style="margin-top:6px;border-color:var(--purple);background:var(--purple-tint)">
            <span class="cp-supply-icon">🍬</span>
            <span class="cp-supply-lbl" style="color:var(--purple)">เจล (ว่าง= auto ตามนักวิ่ง)</span>
            <input class="num-inp cp-supply-inp" type="number" value="${cp.gelQty<0?'':cp.gelQty}" placeholder="auto"
              min="0" max="99999" style="width:72px!important;color:var(--purple)"
              onclick="event.stopPropagation()" oninput="cpEdit('${cp.id}','gelQty',this.value===''?-1:this.value)">
            <span class="cp-supply-unit">ชิ้น</span>
          </div>` : ''}
        </div>
      </div>
      <div class="cp-result-row" id="cpr-${cp.id}"></div>
    </div>
  </div>`;
}
function renderCPs(){
  const list = $('cp-list');
  if (!checkpoints.length){ list.innerHTML = '<div class="job-empty">ยังไม่มีจุดน้ำ — กด “＋ เพิ่มจุดน้ำ”</div>'; return; }
  list.innerHTML = checkpoints.map((cp,i) => renderCPItem(cp,i)).join('');
}

// ════ CALC ═══════════════════════════════════════════════════
function computePoints(){
  const gBufPct  = toNum($('gbuf').value, 0);
  const gMult    = 1 + gBufPct / 100;
  const cupMult  = toNum($('cupbuf').value, 1) || 1;
  const cupMl    = toNum($('cup-size').value, 180) || 180;
  const hasFruitG= $('has-fruit').checked;
  const wKey     = $('water-type').value, eKey = $('elec-type').value;
  const wPreset  = WATER_PRESETS[wKey] || WATER_PRESETS['1500_6'];
  const ePreset  = ELEC_PRESETS[eKey] || ELEC_PRESETS['250_spon'];
  const wCPB     = toInt($('water-cpb').value, wPreset.cpb) || 1;
  const wBPP     = toInt($('water-bpp').value, wPreset.bpp) || 1;
  const eCPB     = toInt($('elec-cpb').value, ePreset.cpb) || 1;
  const eBPP     = toInt($('elec-bpp').value, ePreset.bpp) || 1;
  const bottleMl = wPreset.ml || 1500;
  const wLabel   = wPreset.label, eLabel = ePreset.label;

  const points = checkpoints.map(cp => {
    const active   = dists.filter(d => cp.distIds.includes(d.id));
    const runners  = active.reduce((s,d) => s + toInt(d.runners,0), 0);
    const distLabels = active.map(d => d.label);
    const distDisp = active.map(d => ({ text: (d.km > 0 ? fmtKm(d.km) : (d.label || '—')), idx: dists.indexOf(d) }));
    const runnersWithBuf = Math.round(runners * gMult);
    // โหมด "เพิ่มเฉพาะแก้ว" (cuponly): แก้วคิดจากนักวิ่งจริง ไม่บวกบัฟเฟอร์รวม (ไปเผื่อที่ขวดน้ำแล้ว)
    // โหมด "ปริมาณจริง" (volume): แก้วคิดจากนักวิ่ง+บัฟเฟอร์รวม เพราะขวดน้ำคำนวณจากแก้ว
    const cupBase  = (cupMode === 'cuponly') ? runners : runnersWithBuf;
    const cups     = Math.round(cupBase * cupMult);

    let waterBottles;
    if (cupMode === 'volume') waterBottles = Math.ceil((cups * cupMl) / bottleMl);
    else                      waterBottles = Math.ceil(runnersWithBuf / wCPB);
    if (!isFinite(waterBottles) || waterBottles < 0) waterBottles = 0;

    const waterPacks = Math.ceil(waterBottles / wBPP);
    const eCups      = cp.hasElec ? runnersWithBuf : 0;
    const elecBottles= cp.hasElec ? Math.ceil(eCups / eCPB) : 0;
    const elecPacks  = cp.hasElec ? Math.ceil(elecBottles / eBPP) : 0;
    const tables = toInt(cp.tables,0), waste = toInt(cp.waste,0), bins = toInt(cp.bins,0);
    const trays  = (hasFruitG && cp.hasFruit) ? toInt(cp.trays,0) : 0;
    const gelQty = cp.hasGel ? ((cp.gelQty < 0) ? runnersWithBuf : toInt(cp.gelQty,0)) : 0;

    return { ...cp, runners, runnersWithBuf, distLabels, distDisp, cups, waterBottles, waterPacks,
      eCups, elecBottles, elecPacks, tables, trays, waste, bins, gelQty,
      hasElec: !!cp.hasElec, hasFruit: hasFruitG && cp.hasFruit, hasGel: !!cp.hasGel, wLabel, eLabel };
  });
  return { points, gBufPct, gMult, cupMult, wLabel, eLabel };
}

function calc(){
  const { points, gBufPct, gMult, cupMult, wLabel, eLabel } = computePoints();
  lastPoints = points;
  updateNotes(wLabel, eLabel);

  const totalRunnersRaw = dists.reduce((s,d) => s + toInt(d.runners,0), 0);
  const totalRunners = Math.round(totalRunnersRaw * gMult);

  // per-cp badges
  points.forEach(p => {
    const el = $('cpr-' + p.id); if (!el) return;
    el.innerHTML = [
      `<span class="cp-res-badge crb-gray">👥 ${fmt(p.runners)}${p.runnersWithBuf>p.runners?' → '+fmt(p.runnersWithBuf):''} คน</span>`,
      `<span class="cp-res-badge crb-blue">🥤 ${fmt(p.cups)} แก้ว</span>`,
      `<span class="cp-res-badge crb-amber">🍶 ${fmt(p.waterBottles)} ขวด · ${fmt(p.waterPacks)} แพ็ค</span>`,
      p.eCups>0 ? `<span class="cp-res-badge crb-teal">💧 ${fmt(p.eCups)} แก้ว · ${fmt(p.elecBottles)} ขวด · ${fmt(p.elecPacks)} แพ็ค</span>` : '',
      p.hasGel ? `<span class="cp-res-badge crb-purple">🍬 Gel ${fmt(p.gelQty)} ชิ้น</span>` : '',
      p.trays>0 ? `<span class="cp-res-badge crb-amber">🍊 ${fmt(p.trays)} ถาด</span>` : '',
    ].filter(Boolean).join('');
  });

  const T = f => points.reduce((s,p) => s + f(p), 0);
  const tCups=T(p=>p.cups), tECups=T(p=>p.eCups), tWB=T(p=>p.waterBottles), tWP=T(p=>p.waterPacks),
        tEB=T(p=>p.elecBottles), tEP=T(p=>p.elecPacks), tTables=T(p=>p.tables), tWaste=T(p=>p.waste),
        tBins=T(p=>p.bins), tTrays=T(p=>p.trays), tGel=T(p=>p.gelQty);

  const bufParts = [];
  if (gBufPct>0) bufParts.push(`+${gBufPct}% รวม`);
  if (cupMult>1) bufParts.push(`แก้ว×${cupMult} (${cupMode==='volume'?'ปริมาณจริง':'เฉพาะแก้ว'})`);
  const bufLabel = bufParts.join(' · ') || 'ไม่มีบัฟเฟอร์';
  $('page-sub').textContent = `นักวิ่ง ${fmt(totalRunners)} คน${gBufPct>0?` (จาก ${fmt(totalRunnersRaw)})`:''} · ${points.length} จุดน้ำ · บัฟเฟอร์ ${bufLabel}`;

  $('sum-grid').innerHTML = [
    { c:'cb', icon:'👟', val:fmt(totalRunners), unit:gBufPct>0?`คน (+${gBufPct}%)`:'คน', lbl:'นักวิ่งทั้งหมด' },
    { c:'cg', icon:'🥤', val:fmt(tCups), unit:'ใบ', lbl:'แก้วน้ำรวม' },
    { c:'ca', icon:'🍶', val:fmt(tWB), unit:`ขวด / ${fmt(tWP)} แพ็ค`, lbl:wLabel },
    { c:'ct', icon:'💧', val:fmt(tECups), unit:`ใบ · ${fmt(tEB)} ขวด`, lbl:eLabel },
    { c:'cp', icon:'📍', val:points.length, unit:'จุด', lbl:'จุดน้ำทั้งหมด' },
  ].map(s => `<div class="sum-card ${s.c}">
    <div class="sum-icon">${s.icon}</div><div class="sum-val">${s.val}</div>
    <div class="sum-unit">${s.unit}</div><div class="sum-lbl">${s.lbl}</div></div>`).join('');

  $('tbody').innerHTML = points.map((p,i) => {
    const tagHtml = p.distDisp.map(x =>
      `<span class="tag" style="border-color:${DIST_COLORS[(x.idx>=0?x.idx:0)%DIST_COLORS.length]}">${esc(x.text)}</span>`).join('');
    return `<tr>
      <td><span class="pt-badge">${String(i+1).padStart(2,'0')}</span></td>
      <td class="nm">${p.km||'—'}</td>
      <td style="font-weight:600;color:var(--text)">${esc(p.name)}</td>
      <td><div class="tags">${tagHtml}</div></td>
      <td class="nm">${fmt(p.runnersWithBuf)}</td>
      <td><div class="tags">
        <span class="cp-tag ct-w">น้ำ</span>
        ${p.hasElec?'<span class="cp-tag ct-e">เกลือแร่</span>':''}
        ${p.hasFruit?'<span class="cp-tag ct-f">ผลไม้</span>':''}
        ${p.hasGel?'<span class="cp-tag ct-g">Gel</span>':''}</div></td>
      <td class="nm n-blue nb">${fmt(p.cups)}</td>
      <td class="nm">${fmt(p.waterBottles)}</td><td class="nm n-amber nb">${fmt(p.waterPacks)}</td>
      <td class="nm ${p.eCups>0?'n-teal nb':''}">${p.eCups>0?fmt(p.eCups):'<span class="dash">—</span>'}</td>
      <td class="nm">${p.elecBottles>0?fmt(p.elecBottles):'<span class="dash">—</span>'}</td>
      <td class="nm">${p.elecPacks>0?fmt(p.elecPacks):'<span class="dash">—</span>'}</td>
      <td class="nm ${p.hasGel?'n-purple nb':''}">${p.hasGel?fmt(p.gelQty):'<span class="dash">—</span>'}</td>
      <td class="nm">${fmt(p.tables)}</td><td class="nm">${fmt(p.waste)}</td>
      <td class="nm">${fmt(p.bins)}</td>
      <td class="nm">${p.trays>0?fmt(p.trays):'<span class="dash">—</span>'}</td>
    </tr>`;
  }).join('');

  $('tfoot').innerHTML = `<tr class="tfoot">
    <td colspan="4">รวม</td>
    <td class="nm">${fmt(totalRunners)}</td><td></td>
    <td class="nm n-blue">${fmt(tCups)}</td>
    <td class="nm">${fmt(tWB)}</td><td class="nm n-amber">${fmt(tWP)}</td>
    <td class="nm n-teal">${fmt(tECups)}</td>
    <td class="nm">${fmt(tEB)}</td><td class="nm">${fmt(tEP)}</td>
    <td class="nm n-purple">${fmt(tGel)}</td>
    <td class="nm">${fmt(tTables)}</td><td class="nm">${fmt(tWaste)}</td>
    <td class="nm">${fmt(tBins)}</td><td class="nm">${fmt(tTrays)}</td></tr>`;

  $('eq-grid').innerHTML = [
    { icon:'🥤', name:'แก้วน้ำ', val:fmt(tCups), unit:'ใบ' },
    { icon:'🍶', name:wLabel, val:fmt(tWB), unit:`ขวด / ${fmt(tWP)} แพ็ค` },
    { icon:'💧', name:'แก้วเกลือแร่', val:fmt(tECups), unit:'ใบ' },
    { icon:'🧴', name:eLabel, val:fmt(tEB), unit:`ขวด / ${fmt(tEP)} แพ็ค` },
    { icon:'🪑', name:'โต๊ะ', val:fmt(tTables), unit:'ตัว' },
    { icon:'🗑️', name:'ถุงขยะ', val:fmt(tWaste), unit:'แพ็ค' },
    { icon:'🪣', name:'ถังขยะ', val:fmt(tBins), unit:'ใบ' },
    { icon:'🍬', name:'เจล', val:fmt(tGel), unit:'ชิ้น' },
    { icon:'🍽️', name:'ถาด+มีด', val:fmt(tTrays), unit:'ชุด' },
    { icon:'📍', name:'จุดน้ำ', val:points.length, unit:'จุด' },
  ].map(e => `<div class="eq-card">
    <div class="eq-icon">${e.icon}</div><div class="eq-val">${e.val}</div>
    <div class="eq-unit">${e.unit}</div><div class="eq-name">${e.name}</div></div>`).join('');

  autosave();
}

// ════ Settings get/apply ═════════════════════════════════════
function getSettings(){
  return {
    gbuf: $('gbuf').value, cupbuf: $('cupbuf').value, cupMode,
    cupSize: $('cup-size').value, waterType: $('water-type').value,
    waterCPB: $('water-cpb').value, waterBPP: $('water-bpp').value,
    elecType: $('elec-type').value, elecCPB: $('elec-cpb').value, elecBPP: $('elec-bpp').value,
    hasFruit: $('has-fruit').checked,
  };
}
function applySettings(s){
  if (!s) return;
  $('gbuf').value = s.gbuf || '0';
  $('cupbuf').value = s.cupbuf || '1';
  $('cup-size').value = s.cupSize || '180';
  $('water-type').value = s.waterType || '1500_6';
  $('water-cpb').value = s.waterCPB || 10;
  $('water-bpp').value = s.waterBPP || 6;
  $('elec-type').value = s.elecType || '250_spon';
  $('elec-cpb').value = s.elecCPB || 2;
  $('elec-bpp').value = s.elecBPP || 24;
  $('has-fruit').checked = s.hasFruit !== false;
  setCupMode(s.cupMode === 'cuponly' ? 'cuponly' : 'volume');
  const gv = String(s.gbuf || '0');
  document.querySelectorAll('#buf-chips .buf-chip').forEach(ch => ch.classList.toggle('active', ch.dataset.val === gv));
  const cv = String(s.cupbuf || '1');
  document.querySelectorAll('#cup-buf-chips .buf-chip').forEach(ch => ch.classList.toggle('active', ch.dataset.val === cv));
}

// ════ Save / Load jobs (localStorage) ════════════════════════
function _jobs(){ try { return JSON.parse(localStorage.getItem(LS.jobs) || '[]'); } catch(e){ return []; } }
function _setJobs(j){ try { localStorage.setItem(LS.jobs, JSON.stringify(j)); } catch(e){ showToast('❌ บันทึกไม่ได้: '+e.message,'err'); } }

function openSaveNewModal(){ $('save-name-inp').value = currentJobName || ''; $('save-new-modal').classList.add('show'); setTimeout(()=>$('save-name-inp').focus(),80); }
function openSaveOverModal(){
  const jobs = _jobs();
  if (!jobs.length){ showToast('⚠️ ยังไม่มีงานบันทึกไว้','err'); return; }
  $('save-over-select').innerHTML = '<option value="">— เลือกงาน —</option>' +
    jobs.map(j => `<option value="${esc(j.id)}">${esc(j.name)} (${esc(j.date||'')})</option>`).join('');
  $('save-over-modal').classList.add('show');
}
function closeSaveModal(){ $('save-new-modal').classList.remove('show'); $('save-over-modal').classList.remove('show'); }

function _doSave(name){
  name = (name || '').trim() || 'งาน ' + new Date().toLocaleDateString('th-TH');
  const jobs = _jobs();
  const idx = jobs.findIndex(j => j.name === name);
  const id = idx >= 0 ? jobs[idx].id : 'job_' + Date.now();
  const payload = { id, name, date: new Date().toLocaleString('th-TH', { dateStyle:'short', timeStyle:'short' }),
    dists: JSON.parse(JSON.stringify(dists)), checkpoints: JSON.parse(JSON.stringify(checkpoints)), settings: getSettings() };
  if (idx >= 0) jobs.splice(idx, 1);
  jobs.unshift(payload);
  if (jobs.length > 30) jobs.pop();
  _setJobs(jobs);
  currentJobName = name;
  renderJobList();
  showToast('💾 บันทึก "' + name + '" แล้ว','ok');
}
function confirmSaveNew(){ const n = $('save-name-inp').value; closeSaveModal(); _doSave(n); }
function confirmSaveOver(){
  const sel = $('save-over-select'); if (!sel.value){ showToast('⚠️ กรุณาเลือกงานก่อน','err'); return; }
  const job = _jobs().find(j => j.id === sel.value); closeSaveModal();
  if (job) _doSave(job.name);
}
function renderJobList(){
  const jobs = _jobs(), el = $('job-list');
  if (!jobs.length){ el.innerHTML = '<div class="job-empty">ยังไม่มีงานที่บันทึกไว้</div>'; return; }
  el.innerHTML = jobs.map(j => `
    <div class="job-item">
      <div class="job-info" onclick="loadJob('${esc(j.id)}')" title="คลิกเพื่อโหลด">
        <div class="job-name">📋 ${esc(j.name)}</div>
        <div class="job-date">${esc(j.date||'')}</div>
      </div>
      <button class="job-del" onclick="deleteJob('${esc(j.id)}');event.stopPropagation()" title="ลบ">✕</button>
    </div>`).join('');
}
function loadJob(id){ const j = _jobs().find(x => x.id === id); if (j) _applyJob(j); }
function deleteJob(id){
  if (!confirm('ลบงานนี้?')) return;
  _setJobs(_jobs().filter(j => j.id !== id)); renderJobList(); showToast('🗑 ลบแล้ว','ok');
}
function _applyJob(j){
  if (!j.dists || !j.checkpoints){ showToast('❌ ไฟล์ไม่ถูกต้อง','err'); return; }
  dists = j.dists; checkpoints = j.checkpoints; currentJobName = j.name || '';
  cpIdCnt = checkpoints.length + 1;
  applySettings(j.settings);
  renderDists(); renderCPs(); calc();
  showToast('📋 โหลด "' + (j.name||'งาน') + '" แล้ว','ok');
}

// ════ Import / Export JSON ═══════════════════════════════════
function exportCurrentJSON(){
  const data = { name: currentJobName || 'Race Water', date: new Date().toISOString(), dists, checkpoints, settings: getSettings() };
  _download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}), 'race_water_' + new Date().toISOString().slice(0,10) + '.json');
  showToast('⬇ สำรอง JSON แล้ว','ok');
}
function importJSON(){
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = '.json';
  inp.onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    const r = new FileReader();
    r.onload = ev => { try { _applyJob(JSON.parse(ev.target.result)); } catch(err){ showToast('❌ '+err.message,'err'); } };
    r.readAsText(f);
  };
  inp.click();
}
function _download(blob, name){
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(a.href), 1000);
}
function _exportName(){ return currentJobName || 'Race Water'; }
function _todayStr(){
  const d = new Date();
  return `${String(d.getDate()).padStart(2,'0')}-${String(d.getMonth()+1).padStart(2,'0')}-${d.getFullYear()+543}`;
}

// ════ Export Excel / CSV ═════════════════════════════════════
function _tableData(){
  const P = lastPoints;
  const wL = P[0]?.wLabel || 'น้ำ', eL = P[0]?.eLabel || 'เกลือแร่';
  const T = f => P.reduce((s,p) => s + f(p), 0);
  const header = ['จุด','กม.','ชื่อจุด','ระยะที่ผ่าน','นักวิ่ง','บริการ',
    'แก้วน้ำ','ขวด '+wL,'แพ็ค '+wL,'แก้วเกลือแร่','ขวด '+eL,'แพ็ค '+eL,'เจล','โต๊ะ','ถุงขยะ','ถังขยะ','ถาด+มีด'];
  const rows = P.map((p,i) => [i+1, p.km||'', p.name, (p.distDisp?p.distDisp.map(x=>x.text):p.distLabels).join(', '), p.runnersWithBuf,
    ['น้ำ',p.hasElec?'เกลือแร่':'',p.hasFruit?'ผลไม้':'',p.hasGel?'Gel':''].filter(Boolean).join('+'),
    p.cups, p.waterBottles, p.waterPacks, p.eCups, p.elecBottles, p.elecPacks, p.gelQty, p.tables, p.waste, p.bins, p.trays]);
  const total = ['รวม','','','', T(p=>p.runnersWithBuf),'', T(p=>p.cups), T(p=>p.waterBottles), T(p=>p.waterPacks),
    T(p=>p.eCups), T(p=>p.elecBottles), T(p=>p.elecPacks), T(p=>p.gelQty), T(p=>p.tables), T(p=>p.waste), T(p=>p.bins), T(p=>p.trays)];
  return { header, rows, total, wL, eL, T };
}
function exportXlsx(){
  if (typeof XLSX === 'undefined'){ showToast('❌ โหลดไลบรารี Excel ไม่สำเร็จ (ต้องต่อเน็ต)','err'); return; }
  const { header, rows, total, wL, eL, T } = _tableData();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([header, ...rows, total]), 'จุดน้ำ');
  const eq = [['รายการ','จำนวน','หน่วย'],
    ['แก้วน้ำ', T(p=>p.cups),'ใบ'], [wL, T(p=>p.waterBottles),'ขวด'], ['แพ็ค'+wL, T(p=>p.waterPacks),'แพ็ค'],
    ['แก้วเกลือแร่', T(p=>p.eCups),'ใบ'], [eL, T(p=>p.elecBottles),'ขวด'], ['แพ็ค'+eL, T(p=>p.elecPacks),'แพ็ค'],
    ['เจล', T(p=>p.gelQty),'ชิ้น'], ['โต๊ะ', T(p=>p.tables),'ตัว'], ['ถุงขยะ', T(p=>p.waste),'แพ็ค'],
    ['ถังขยะ', T(p=>p.bins),'ใบ'], ['ถาด+มีด', T(p=>p.trays),'ชุด'], ['จุดน้ำ', lastPoints.length,'จุด']];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(eq), 'อุปกรณ์รวม');
  XLSX.writeFile(wb, `${_exportName()} — ${_todayStr()}.xlsx`);
  showToast('⬇ ดาวน์โหลด Excel แล้ว','ok');
}
function exportCSV(){
  const { header, rows, total } = _tableData();
  const esc2 = v => { const s = String(v); return /[",\n]/.test(s) ? '"'+s.replace(/"/g,'""')+'"' : s; };
  const csv = [header, ...rows, total].map(r => r.map(esc2).join(',')).join('\r\n');
  _download(new Blob(['﻿'+csv],{type:'text/csv;charset=utf-8'}), `${_exportName()} — ${_todayStr()}.csv`);
  showToast('📄 ดาวน์โหลด CSV แล้ว (เปิดใน Google Sheets/Excel ได้)','ok');
}

// ════ Toast ══════════════════════════════════════════════════
let _toastT = null;
function showToast(msg, type){
  const t = $('toast'); t.textContent = msg; t.className = `toast ${type||''} show`;
  clearTimeout(_toastT); _toastT = setTimeout(() => t.className = 'toast', 3200);
}

// ════ Autosave ═══════════════════════════════════════════════
let _asTimer = null;
function autosave(){
  clearTimeout(_asTimer);
  _asTimer = setTimeout(() => {
    try {
      localStorage.setItem(LS.autosave, JSON.stringify({ name: currentJobName,
        dists, checkpoints, settings: getSettings(), ts: Date.now() }));
    } catch(e){}
  }, 700);
}
function loadAutosave(){
  try {
    const d = JSON.parse(localStorage.getItem(LS.autosave) || 'null');
    if (!d || !d.dists || !d.checkpoints) return false;
    dists = d.dists; checkpoints = d.checkpoints; currentJobName = d.name || '';
    cpIdCnt = checkpoints.length + 1;
    applySettings(d.settings);
    return true;
  } catch(e){ return false; }
}
function resetAll(){
  if (!confirm('รีเซ็ตข้อมูลทั้งหมด?\nระยะทาง จุดน้ำ และการตั้งค่าจะถูกล้าง')) return;
  dists = [{ id:'d0', label:'ระยะ 1', km:0, runners:0 }];
  checkpoints = []; cpIdCnt = 1; currentJobName = '';
  applySettings({});
  try { localStorage.removeItem(LS.autosave); } catch(e){}
  renderDists(); renderCPs(); calc();
  showToast('🔄 รีเซ็ตเรียบร้อย','ok');
}

// ════ VIEW switching ═════════════════════════════════════════
function showView(v){
  document.querySelectorAll('.view').forEach(el => el.classList.remove('on'));
  $('view-' + v).classList.add('on');
  $('tab-race').classList.toggle('on', v === 'race');
  $('tab-ice').classList.toggle('on', v === 'ice');
  document.querySelectorAll('.mob-nav-btn').forEach(b => b.classList.remove('on'));
  if (v === 'ice'){
    $('mob-btn-ice').classList.add('on');
  } else {
    // race: default to summary visible on mobile
    if (window.innerWidth <= 768){
      $('sidebar').classList.remove('mob-open');
      const main = document.querySelector('#view-race .main');
      if (main) main.style.display = '';
    }
    $('mob-btn-summary').classList.add('on');
  }
  window.scrollTo(0,0);
}

// ════ Mobile nav (race view) ═════════════════════════════════
function mobShow(which){
  if (window.innerWidth > 768){ return; }
  showView('race');
  const sb = $('sidebar'), main = document.querySelector('#view-race .main');
  const showSettings = which === 'settings';
  sb.classList.toggle('mob-open', showSettings);
  if (main) main.style.display = showSettings ? 'none' : '';
  $('mob-btn-settings').classList.toggle('on', showSettings);
  $('mob-btn-summary').classList.toggle('on', !showSettings);
  $('mob-btn-ice').classList.remove('on');
  window.scrollTo(0,0);
}

// ════════════════════════════════════════════════════════════
// ICE TANK
// ════════════════════════════════════════════════════════════
let iceState = { mode:'have', size: 100, custom: false, customL: 150, tanks: 1, need:{ b600:0, b350:0, b1500:0 }, overrides: {} };

const ICE_DEFS = [
  { key:'b600',  cap:'ขวด 600 ml' },
  { key:'b350',  cap:'ขวด 350 ml' },
  { key:'b1500', cap:'ขวด 1.5 L' },
];

function loadIce(){
  try {
    const d = JSON.parse(localStorage.getItem(LS.ice) || 'null');
    if (d) iceState = Object.assign(iceState, d);
  } catch(e){}
  if (!iceState.need) iceState.need = { b600:0, b350:0, b1500:0 };
  if (!iceState.mode) iceState.mode = 'have';
}
function saveIce(){ try { localStorage.setItem(LS.ice, JSON.stringify(iceState)); } catch(e){} }

// ขวดต่อถัง: ใช้ค่าสำเร็จรูป (preset) หรือประเมินเชิงเส้นสำหรับถังกำหนดเอง — override แก้ได้ทั้งคู่ (เก็บตามค่าลิตร)
function iceRow(l){
  const base = ICE_TANK_PRESETS.find(p => p.l === l);
  const ov = iceState.overrides[l] || {};
  const est = { b600: Math.floor(l*ICE_TANK_PER_LITER.b600), b350: Math.floor(l*ICE_TANK_PER_LITER.b350), b1500: Math.floor(l*ICE_TANK_PER_LITER.b1500) };
  const def = base || est;
  return { b600: ov.b600 ?? def.b600, b350: ov.b350 ?? def.b350, b1500: ov.b1500 ?? def.b1500 };
}
function _iceCurrentL(){ return iceState.custom ? toInt(iceState.customL,0) : iceState.size; }

function renderIceSizes(){
  $('ice-sizes').innerHTML = ICE_TANK_PRESETS.map(p =>
    `<button class="ice-size ${!iceState.custom && iceState.size===p.l?'on':''}" onclick="iceSelect(${p.l})">${p.l} L</button>`).join('')
    + `<button class="ice-size custom ${iceState.custom?'on':''}" onclick="iceSelect('custom')">กำหนดเอง</button>`;
  $('ice-custom-field').style.display = iceState.custom ? '' : 'none';
  $('ice-custom-l').value = iceState.customL;
  $('ice-tanks').value = iceState.tanks;
}
function iceSelect(l){
  if (l === 'custom'){ iceState.custom = true; }
  else { iceState.custom = false; iceState.size = l; }
  saveIce(); renderIceSizes(); renderIceOutput();
}

// ── สลับโหมด: 'have' (มีถัง→ดูขวด) / 'need' (มีขวด→ดูถัง) ──
function setIceMode(m){ iceState.mode = m; saveIce(); renderIceModeUI(); }
function renderIceModeUI(){
  const need = iceState.mode === 'need';
  $('icemode-have').classList.toggle('on', !need);
  $('icemode-need').classList.toggle('on', need);
  $('ice-tanks-field').style.display = need ? 'none' : '';
  $('ice-need').style.display   = need ? '' : 'none';
  $('ice-cards').style.display  = need ? 'none' : '';
  $('ice-result').style.display = need ? '' : 'none';
  $('ice-intro').innerHTML = need
    ? 'เลือกขนาดถังที่จะใช้ แล้วกรอก <b>จำนวนขวดที่ต้องแช่</b> (เฉพาะขนาดที่ใช้ — ช่องที่ไม่ใช้เว้นว่างได้) ระบบจะบอกว่าต้องเตรียมถังกี่ใบ'
    : 'เลือกขนาดถังและจำนวนถังที่มี เพื่อดูว่าแช่ขวดน้ำได้กี่ขวด (ค่าสำเร็จรูปรวมพื้นที่น้ำแข็งแล้ว) ปรับตัวเลขให้ตรงกับถังจริงได้';
  renderIceOutput();
}
function renderIceOutput(){ if (iceState.mode === 'need') renderIceResult(); else renderIceCards(); }

// ════ โหมด A: มีถัง → ดูได้กี่ขวด ════
function renderIceCards(){
  const l = _iceCurrentL();
  const row = iceRow(l);
  const tanks = toInt(iceState.tanks,1) || 1;
  $('ice-cards').innerHTML = ICE_DEFS.map(d => {
    const per = row[d.key];
    return `<div class="ice-card">
      <div class="cap">${d.cap}</div>
      <div class="big" id="ice-big-${d.key}">${fmt(per*tanks)}</div>
      <div class="per" id="ice-per-${d.key}">${fmt(per)} ขวด/ถัง × ${fmt(tanks)} ถัง</div>
      <div class="edit-row">
        <label>ปรับค่า/ถัง:</label>
        <input class="ice-edit-inp" type="number" min="0" max="9999" value="${per}" inputmode="numeric"
          oninput="iceEdit('${d.key}',this.value)">
      </div>
    </div>`;
  }).join('');
  $('ice-note').innerHTML = `ถังที่เลือก: <b>${fmt(l)} ลิตร</b> × ${fmt(tanks)} ถัง · ` +
    `ค่าเป็น <b>ค่าสำเร็จรูปรวมพื้นที่น้ำแข็งแล้ว</b> — ขวดเล็กแช่ได้มากกว่าขวดใหญ่ ` +
    `${ICE_TANK_PRESETS.some(p=>p.l===l)?'แก้ตัวเลข/ถังให้ตรงกับถังจริงของคุณได้ แล้วระบบจะจำค่าไว้':'ถังกำหนดเองประเมินแบบเชิงเส้น ปรับค่า/ถังเองได้ แล้วระบบจะจำค่าไว้'}`;
}
function iceEdit(key, val){
  const l = _iceCurrentL();
  if (!iceState.overrides[l]) iceState.overrides[l] = {};
  iceState.overrides[l][key] = toInt(val, 0);
  saveIce();
  const per = toInt(val,0), tanks = toInt(iceState.tanks,1) || 1;
  const big = $('ice-big-'+key), pe = $('ice-per-'+key);
  if (big) big.textContent = fmt(per*tanks);
  if (pe) pe.textContent = `${fmt(per)} ขวด/ถัง × ${fmt(tanks)} ถัง`;
}

// ════ โหมด B: มีขวด → ต้องใช้กี่ถัง (แยกถังตามขนาดขวด) ════
function _iceResultData(){
  const l = _iceCurrentL();
  const row = iceRow(l);
  let total = 0;
  const rows = ICE_DEFS.map(d => {
    const per = row[d.key] || 0;
    const want = toInt(iceState.need[d.key], 0);
    const tanks = (want > 0 && per > 0) ? Math.ceil(want / per) : 0;
    total += tanks;
    return { key:d.key, cap:d.cap, per, want, tanks };
  });
  return { l, rows, total, anyWant: rows.some(r => r.want > 0) };
}
function _iceTotalHtml(D){ return D.anyWant ? `${fmt(D.total)} <small>ถัง</small>` : '—'; }
function renderIceResult(){
  const D = _iceResultData();
  const used = D.rows.filter(r => r.want > 0);
  const bodyRows = used.map(r =>
    `<tr>
      <td class="c">${r.cap}</td>
      <td class="e"><input class="ice-edit-inp" type="number" min="0" max="9999" value="${r.per}" inputmode="numeric" oninput="iceEditCap('${r.key}',this.value)"></td>
      <td class="k" id="ice-rk-${r.key}">${fmt(r.want)} ÷ ${fmt(r.per)}</td>
      <td class="t" id="ice-rt-${r.key}"><b>${fmt(r.tanks)}</b> ถัง</td>
    </tr>`).join('');
  $('ice-result').innerHTML =
    `<div class="ice-res-head">
      <div class="cap">ต้องเตรียมถังทั้งหมด</div>
      <div class="big" id="ice-res-total">${_iceTotalHtml(D)}</div>
      <div class="sub">ถัง <b>${fmt(D.l)} ลิตร</b> · แยกถังตามขนาดขวด</div>
    </div>` +
    (D.anyWant
      ? `<table class="ice-res-tbl">
          <thead><tr><th>ขนาดขวด</th><th>ขวด/ถัง</th><th>คิดจาก</th><th>จำนวนถัง</th></tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>`
      : `<div class="ice-res-empty">กรอกจำนวนขวดที่ต้องแช่ด้านบน แล้วระบบจะคำนวณจำนวนถังให้</div>`);
  $('ice-note').innerHTML = `คิดแบบ <b>แยกถังตามขนาดขวด</b> (ไม่แช่ขวดคละขนาดในถังเดียว) · ` +
    `จำนวนถัง = ปัดขึ้นจาก (จำนวนขวด ÷ ขวดต่อถัง) · ` +
    `${ICE_TANK_PRESETS.some(p=>p.l===D.l)?'ปรับค่าขวด/ถังให้ตรงกับถังจริงได้':'ถังกำหนดเองประเมินแบบเชิงเส้น ปรับค่าขวด/ถังเองได้'} แล้วระบบจะจำค่าไว้`;
}
function _recalcIceResult(){
  const D = _iceResultData();
  const totalEl = $('ice-res-total');
  if (totalEl) totalEl.innerHTML = _iceTotalHtml(D);
  D.rows.forEach(r => {
    const kEl = $('ice-rk-'+r.key), tEl = $('ice-rt-'+r.key);
    if (kEl) kEl.textContent = `${fmt(r.want)} ÷ ${fmt(r.per)}`;
    if (tEl) tEl.innerHTML = `<b>${fmt(r.tanks)}</b> ถัง`;
  });
}
// กรอกจำนวนขวด → rebuild ตาราง (แถวอาจเพิ่ม/ลด) แต่ไม่เสียโฟกัส เพราะช่องกรอกอยู่คนละบล็อก
function iceNeed(key, val){ iceState.need[key] = toInt(val, 0); saveIce(); renderIceResult(); }
// แก้ค่าขวด/ถังในตารางผล → patch เฉพาะตัวเลข ไม่ rebuild (คงโฟกัสช่องที่พิมพ์)
function iceEditCap(key, val){
  const l = _iceCurrentL();
  if (!iceState.overrides[l]) iceState.overrides[l] = {};
  iceState.overrides[l][key] = toInt(val, 0);
  saveIce();
  _recalcIceResult();
}

function iceInit(){
  loadIce();
  renderIceSizes();
  ICE_DEFS.forEach(d => {
    const el = $('ice-need-'+d.key);
    if (el){
      el.value = iceState.need[d.key] ? iceState.need[d.key] : '';
      el.addEventListener('input', ev => iceNeed(d.key, ev.target.value));
    }
  });
  $('ice-tanks').addEventListener('input', e => { iceState.tanks = toInt(e.target.value,1); saveIce(); if (iceState.mode!=='need') renderIceCards(); });
  $('ice-custom-l').addEventListener('input', e => { iceState.customL = toInt(e.target.value,0); saveIce(); renderIceOutput(); });
  renderIceModeUI();
}

// ════ Input listeners (sidebar bottle inputs) ════════════════
['water-cpb','water-bpp','elec-cpb','elec-bpp'].forEach(id => {
  const el = $(id); if (el) el.addEventListener('input', scheduleCalc);
});

// Enter key + backdrop for modals
$('save-name-inp').addEventListener('keydown', e => { if (e.key === 'Enter') confirmSaveNew(); });
['save-new-modal','save-over-modal'].forEach(id => {
  $(id).addEventListener('click', e => { if (e.target === e.currentTarget) closeSaveModal(); });
});

// ════ Init ═══════════════════════════════════════════════════
initSelects();
const _hadAutosave = loadAutosave();
renderDists(); renderCPs(); renderJobList(); calc(); iceInit();
if (_hadAutosave) showToast('📂 โหลดงานล่าสุดอัตโนมัติ','ok');
