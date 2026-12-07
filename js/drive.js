// ============================================================
// drive.js — บันทึก/โหลดงานผ่าน Google Drive (sync ข้ามเครื่อง)
// ใช้ Google Identity Services (token model) + Drive REST API
// เก็บไฟล์ใน appDataFolder (โฟลเดอร์ซ่อนของแอป — ไม่ยุ่งไฟล์อื่น)
// ============================================================
'use strict';

const GDRIVE = {
  // ใส่ Client ID ตรงนี้ได้ (ถาวร) หรือผู้ใช้กรอกในแอป (เก็บใน localStorage)
  CLIENT_ID: '615113322270-jme58ugb7kue4qo6oljs9e1c13dq8sgs.apps.googleusercontent.com',
  SCOPE: 'https://www.googleapis.com/auth/drive.appdata',
  FILE_NAME: 'racewater_jobs.json',
  GIS_SRC: 'https://accounts.google.com/gsi/client',
  _tokenClient: null,
  _token: null,
  _tokenExp: 0,
  _connected: false,
};
const GCID_KEY = 'rwc_gcid';

function gcid(){ return GDRIVE.CLIENT_ID || (localStorage.getItem(GCID_KEY) || ''); }

function driveSetClientId(){
  const cur = gcid();
  const v = prompt('วาง Google OAuth Client ID (ลงท้ายด้วย .apps.googleusercontent.com)', cur);
  if (v === null) return;
  const id = v.trim();
  try { localStorage.setItem(GCID_KEY, id); } catch(e){}
  GDRIVE._tokenClient = null; GDRIVE._token = null; GDRIVE._connected = false;
  driveSetStatus(id ? 'ตั้งค่า Client ID แล้ว — กด “เชื่อมต่อ Google”' : 'ยังไม่ได้ตั้งค่า Client ID', '');
  if (typeof showToast === 'function') showToast(id ? '✅ บันทึก Client ID แล้ว' : '🗑 ล้าง Client ID แล้ว', 'ok');
}

function driveSetStatus(text, kind){
  const el = document.getElementById('gd-status'); if (!el) return;
  el.textContent = text;
  el.style.color = kind === 'ok' ? 'var(--teal)' : (kind === 'err' ? 'var(--coral)' : 'var(--text3)');
}

function _loadScript(src){
  return new Promise((res, rej) => {
    if (document.querySelector('script[data-gis]')){ res(); return; }
    const s = document.createElement('script');
    s.src = src; s.async = true; s.defer = true; s.dataset.gis = '1';
    s.onload = () => res();
    s.onerror = () => rej(new Error('โหลดไลบรารี Google ไม่สำเร็จ (ต้องต่อเน็ต)'));
    document.head.appendChild(s);
  });
}

async function _ensureTokenClient(){
  const id = gcid();
  if (!id) throw new Error('ยังไม่ได้ตั้งค่า Client ID (กดปุ่ม “ตั้งค่า Client ID”)');
  if (!window.google || !google.accounts || !google.accounts.oauth2){
    await _loadScript(GDRIVE.GIS_SRC);
  }
  if (!GDRIVE._tokenClient){
    GDRIVE._tokenClient = google.accounts.oauth2.initTokenClient({
      client_id: id, scope: GDRIVE.SCOPE, callback: () => {},
    });
  }
  return GDRIVE._tokenClient;
}

function _getToken(){
  return new Promise(async (resolve, reject) => {
    let tc;
    try { tc = await _ensureTokenClient(); } catch(e){ return reject(e); }
    if (GDRIVE._token && Date.now() < GDRIVE._tokenExp - 60000) return resolve(GDRIVE._token);
    tc.callback = (resp) => {
      if (resp && resp.error) return reject(new Error(resp.error_description || resp.error));
      GDRIVE._token = resp.access_token;
      GDRIVE._tokenExp = Date.now() + ((resp.expires_in || 3600) * 1000);
      GDRIVE._connected = true;
      resolve(GDRIVE._token);
    };
    tc.error_callback = (err) => reject(new Error((err && err.type) ? ('ยกเลิก/ปิดหน้าต่าง (' + err.type + ')') : 'เชื่อมต่อไม่สำเร็จ'));
    try { tc.requestAccessToken(); } catch(e){ reject(e); }
  });
}

async function driveConnect(){
  try {
    driveSetStatus('กำลังเชื่อมต่อ...', '');
    await _getToken();
    driveSetStatus('เชื่อมต่อ Google แล้ว ✓', 'ok');
    if (typeof showToast === 'function') showToast('🔗 เชื่อมต่อ Google Drive แล้ว', 'ok');
  } catch(e){
    driveSetStatus('เชื่อมต่อไม่สำเร็จ', 'err');
    if (typeof showToast === 'function') showToast('❌ ' + e.message, 'err');
  }
}

async function _findFileId(token){
  const q = encodeURIComponent(`name='${GDRIVE.FILE_NAME}' and trashed=false`);
  const url = `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,name,modifiedTime)`;
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
  if (!r.ok) throw new Error('อ่าน Drive ไม่สำเร็จ (' + r.status + ')');
  const data = await r.json();
  return (data.files && data.files.length) ? data.files[0].id : null;
}

async function driveSaveJobs(){
  try {
    if (typeof _jobs !== 'function'){ throw new Error('แอปยังไม่พร้อม'); }
    const token = await _getToken();
    driveSetStatus('กำลังบันทึกขึ้น Drive...', '');
    const jobs = _jobs();
    const payload = JSON.stringify({ v: 4, type: 'racewater_jobs', ts: Date.now(), jobs });
    const id = await _findFileId(token);
    const boundary = 'rwc_' + Date.now();
    const meta = id ? { name: GDRIVE.FILE_NAME } : { name: GDRIVE.FILE_NAME, parents: ['appDataFolder'] };
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n` +
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${payload}\r\n` +
      `--${boundary}--`;
    const url = id
      ? `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=multipart`
      : `https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart`;
    const r = await fetch(url, {
      method: id ? 'PATCH' : 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'multipart/related; boundary=' + boundary },
      body,
    });
    if (!r.ok) throw new Error('บันทึกไม่สำเร็จ (' + r.status + ')');
    driveSetStatus(`บันทึกขึ้น Drive แล้ว ✓ (${jobs.length} งาน)`, 'ok');
    if (typeof showToast === 'function') showToast(`☁️ บันทึก ${jobs.length} งาน ขึ้น Drive แล้ว`, 'ok');
  } catch(e){
    driveSetStatus('บันทึกไม่สำเร็จ', 'err');
    if (typeof showToast === 'function') showToast('❌ ' + e.message, 'err');
  }
}

async function driveLoadJobs(){
  try {
    if (typeof _setJobs !== 'function'){ throw new Error('แอปยังไม่พร้อม'); }
    const token = await _getToken();
    driveSetStatus('กำลังโหลดจาก Drive...', '');
    const id = await _findFileId(token);
    if (!id){ driveSetStatus('ยังไม่มีข้อมูลบน Drive', ''); if (typeof showToast==='function') showToast('ℹ️ ยังไม่มีข้อมูลงานบน Drive', 'err'); return; }
    const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media`, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error('โหลดไม่สำเร็จ (' + r.status + ')');
    const data = await r.json();
    if (!data || !Array.isArray(data.jobs)) throw new Error('ไฟล์บน Drive ไม่ถูกต้อง');
    if (!confirm(`โหลด ${data.jobs.length} งานจาก Drive\nจะแทนที่รายการงานที่บันทึกไว้ในเครื่องนี้ ยืนยันหรือไม่?`)) { driveSetStatus('เชื่อมต่อ Google แล้ว ✓', 'ok'); return; }
    _setJobs(data.jobs);
    if (typeof renderJobList === 'function') renderJobList();
    driveSetStatus(`โหลดจาก Drive แล้ว ✓ (${data.jobs.length} งาน)`, 'ok');
    if (typeof showToast === 'function') showToast(`☁️ โหลด ${data.jobs.length} งานจาก Drive แล้ว`, 'ok');
  } catch(e){
    driveSetStatus('โหลดไม่สำเร็จ', 'err');
    if (typeof showToast === 'function') showToast('❌ ' + e.message, 'err');
  }
}

// สถานะเริ่มต้นตอนโหลดหน้า
document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('gd-status')) return;
  driveSetStatus(gcid() ? 'พร้อมเชื่อมต่อ — กด “เชื่อมต่อ Google”' : 'ยังไม่ได้ตั้งค่า Client ID', '');
});
