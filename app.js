'use strict';

/* =========================================================
   ตั้งค่า
   ========================================================= */
const CONFIG = {
  SAMS_URL: 'https://sams.rmuti.ac.th/login',
  // แหล่งข้อมูลหลัก (แก้ไขไฟล์นี้บน GitHub ได้โดยตรง)
  EVENTS_URL: 'data/events.json',
  // (ไม่บังคับ) ถ้าอยากแก้ข้อมูลใน Google Sheet ต่อไป ให้ Publish to web เป็น CSV แล้วใส่ลิงก์ตรงนี้
  // เว็บจะลองโหลดจาก Sheet ก่อน ถ้าโหลดไม่ได้จะใช้ data/events.json แทนอัตโนมัติ
  SHEET_CSV_URL: '',
  TIMEZONE: 'Asia/Bangkok',
};

const TH_MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const TH_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const TH_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const UNITS = {
  AD: { name: 'วิชาการและวิชาชีพ', short: 'วิชาการ' },
  HD: { name: 'สุขภาพกายและสุขภาพจิต', short: 'สุขภาพ' },
  PD: { name: 'บำเพ็ญประโยชน์/สิ่งแวดล้อม', short: 'จิตอาสา' },
  MD: { name: 'คุณธรรม จริยธรรม', short: 'คุณธรรม' },
  CD: { name: 'ศิลปะและวัฒนธรรม', short: 'วัฒนธรรม' },
  TBC: { name: 'รอตรวจสอบ', short: 'รอตรวจสอบ' },
};

/* =========================================================
   ตัวช่วยทั่วไป
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const pad = n => String(n).padStart(2, '0');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = name => `<svg class="i" aria-hidden="true"><use href="#i-${name}"/></svg>`;

function pref(key, fallback) {
  try { const v = localStorage.getItem('rmuti.' + key); return v === null ? fallback : JSON.parse(v); } catch { return fallback; }
}
function setPref(key, value) {
  try { localStorage.setItem('rmuti.' + key, JSON.stringify(value)); } catch { /* ignore */ }
}

/* ---------- วันที่ (ใช้สตริง ISO yyyy-mm-dd ทั้งหมด เลี่ยงปัญหา timezone) ---------- */
const todayISO = () => new Intl.DateTimeFormat('en-CA', { timeZone: CONFIG.TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
let TODAY = todayISO();

function parseISO(s) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(String(s || '').trim());
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}
const toISO = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function addDays(iso, n) { const d = parseISO(iso); d.setDate(d.getDate() + n); return toISO(d); }
function dayDiff(a, b) {
  const x = parseISO(a), y = parseISO(b);
  return Math.round((Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()) - Date.UTC(y.getFullYear(), y.getMonth(), y.getDate())) / 864e5);
}
const monthKey = iso => iso.slice(0, 7);
const lastDayOfMonth = key => { const [y, m] = key.split('-').map(Number); return toISO(new Date(y, m, 0)); };
const monthLabel = key => { const [y, m] = key.split('-').map(Number); return `${TH_MONTHS[m - 1]} ${y + 543}`; };

/* =========================================================
   ข้อมูล: แปลง/ทำให้เป็นมาตรฐาน
   ========================================================= */
function normalizeText(s) {
  return String(s || '')
    .replace(/[๐-๙]/g, d => '0123456789'['๐๑๒๓๔๕๖๗๘๙'.indexOf(d)])
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[่้๊๋์็ัํ]/g, '')
    .replace(/[.()[\]{}"'“”‘’/\\|:;,\-–—_+*=!?@#$%^&~`<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** เดาหน่วยกิจกรรมจากชื่อกิจกรรม (ใช้เฉพาะข้อมูลที่ไม่ได้ระบุหน่วยมา) */
function inferUnitInfo(title, tag, owner, group) {
  const t = [title, tag, owner, group].join(' ');
  const make = (credits, code, status) => ({ unitCredits: String(credits || ''), unitCode: code, unitStatus: status || 'รอตรวจสอบใน SAMS' });
  if (t.includes('ปฐมนิเทศนักศึกษากองทุน')) return make(3, 'AD', 'เทียบเคียงจากคู่มือกิจกรรม');
  if (t.includes('ปฐมนิเทศนักศึกษา') && !t.includes('หอพัก') && !t.includes('กองทุน')) return make(4, 'AD', 'เทียบเคียงจากกิจกรรมบังคับในคู่มือกิจกรรม');
  if (t.includes('ก้าวแรก')) return make(4, 'HD', 'เทียบเคียงจากกิจกรรมบังคับในคู่มือกิจกรรม');
  if (t.includes('พิธีไหว้ครู')) return make(3, 'CD', 'เทียบเคียงจากกิจกรรมบังคับในคู่มือกิจกรรม');
  if (t.includes('อบรมคุณธรรม') || t.includes('คุณธรรมจริยธรรม') || t.includes('นำชีวิตด้วยคุณธรรม')) return make(4, 'MD', 'เทียบเคียงจากกิจกรรมคุณธรรมในคู่มือกิจกรรม');
  if (t.includes('ฟุตบอลประเพณี')) return make('5–15', 'HD', 'เทียบเคียงจากกิจกรรมบังคับในคู่มือกิจกรรม');
  if (t.includes('ปัจฉิมนักศึกษากองทุน') || t.includes('ปัจฉิมนิเทศนักศึกษากองทุน')) return make(3, 'AD', 'เทียบเคียงจากคู่มือกิจกรรม');
  if (t.includes('ปัจฉิมนิเทศนักศึกษา')) return make(3, 'AD', 'เทียบเคียงจากกิจกรรมบังคับในคู่มือกิจกรรม');
  if (t.includes('ESS') || t.includes('ระบบบริการการศึกษา')) return make(4, 'AD', 'เทียบเคียงจากกิจกรรมบังคับเลือกในคู่มือกิจกรรม');
  if (t.includes('สำนักวิทยบริการ') || t.includes('VISIT OARIT')) return make(4, 'AD', 'เทียบเคียงจากกิจกรรมบังคับเลือกในคู่มือกิจกรรม');
  if (t.includes('เปิดโลกกิจกรรม') || t.includes('ปิดโลกกิจกรรม')) return make(4, 'AD', 'เทียบเคียงจากกิจกรรมบังคับเลือกในคู่มือกิจกรรม');
  if (t.includes('ประเพณีลอยกระทง')) return make(4, 'CD', 'เทียบเคียงจากกิจกรรมบังคับเลือกในคู่มือกิจกรรม');
  if (t.includes('ประเพณีสงกรานต์') || t.includes('วันสงกรานต์')) return make(4, 'CD', 'เทียบเคียงจากกิจกรรมบังคับเลือกในคู่มือกิจกรรม');
  if (t.includes('เลือกตั้ง')) return make(4, 'MD', 'เทียบเคียงจากกิจกรรมบังคับเลือกในคู่มือกิจกรรม');
  if (t.includes('บริจาคโลหิต')) return make(5, 'PD', 'เทียบเคียงจากกิจกรรมเลือกอิสระในคู่มือกิจกรรม');
  if (t.includes('ปฐมนิเทศนักศึกษาหอพัก')) return make(3, 'AD', 'เทียบเคียงจากกิจกรรมเลือกอิสระในคู่มือกิจกรรม');
  if (t.includes('พัฒนาความรู้เสริมสร้างประสบการณ์') || t.includes('บัณฑิตที่พึงประสงค์')) return make(4, 'HD', 'เทียบเคียงจากคู่มือกิจกรรม');
  if (t.includes('วันพ่อ') || t.includes('วันคล้ายวันพระราชสมภพ')) return make(4, 'MD', 'เทียบเคียงจากรายการกิจกรรมประจำปีในคู่มือกิจกรรม');
  if (t.includes('เทิดพระเกียรติวันแม่') || t.includes('วันแม่') || t.includes('ถวายพระพร') || t.includes('เฉลิมพระชนมพรรษา') || t.includes('ร่วมจิตน้อมเกล้า') || t.includes('พระมหากรุณาธิคุณ')) return make(4, 'CD', 'เทียบเคียงจากกลุ่มกิจกรรมเทิดพระเกียรติ/วัฒนธรรม');
  if (t.includes('จิตอาสา') || t.includes('พัฒนาชุมชน') || t.includes('ออกค่าย') || t.includes('เดิน-วิ่ง')) return make(4, 'PD', 'คาดการณ์ตามลักษณะกิจกรรม ต้องตรวจสอบใน SAMS');
  if (t.includes('กีฬา') || t.includes('Games') || t.includes('สานสัมพันธ์น้องพี่') || t.includes('ฝึกซ้อมป้องกันอัคคีภัย') || t.includes('Heart Vaccine') || t.includes('ตรวจสุขภาพ')) return make(4, 'HD', 'คาดการณ์ตามลักษณะกิจกรรม ต้องตรวจสอบใน SAMS');
  if (t.includes('ทำบุญ') || t.includes('ตักบาตร')) return make(4, 'CD', 'คาดการณ์ตามกิจกรรมศาสนา/วัฒนธรรม ต้องตรวจสอบใน SAMS');
  if (t.includes('มาตรฐานวิชาชีพ') || t.includes('เตรียมความพร้อมบัณฑิต') || t.includes('Ambassador') || t.includes('ตลาดนัด') || t.includes('คืนสู่เหย้า')) return make(4, 'AD', 'คาดการณ์ตามลักษณะกิจกรรม ต้องตรวจสอบใน SAMS');
  if (t.includes('ผู้นำ') || t.includes('สื่อสารและการทำงานเป็นทีม') || t.includes('พัฒนาศักยภาพ')) return make(4, 'HD', 'คาดการณ์ตามลักษณะกิจกรรมพัฒนาบุคลิกภาพ/ภาวะผู้นำ ต้องตรวจสอบใน SAMS');
  return make('', 'TBC', 'รอตรวจสอบจากประกาศกิจกรรม/SAMS');
}

function normalizeEvent(raw, i) {
  const e = raw || {};
  const pick = (...keys) => { for (const k of keys) if (e[k] !== undefined && String(e[k]).trim() !== '') return String(e[k]).trim(); return ''; };

  const start = (pick('startDate') || '').slice(0, 10);
  let end = (pick('endDate') || start).slice(0, 10);
  if (!parseISO(start)) return null;
  if (!parseISO(end) || end < start) end = start;

  const title = pick('title', 'ชื่อโครงการ / กิจกรรม', 'ชื่อกิจกรรม', 'กิจกรรม');
  if (!title) return null;
  const tag = pick('tag');
  const owner = pick('owner', 'ผู้รับผิดชอบโครงการ', 'ผู้รับผิดชอบ');
  const group = pick('group', 'กลุ่ม', 'หน่วยงาน');
  const inferred = inferUnitInfo(title, tag, owner, group);

  let unitCode = pick('unitCode', 'ด้าน').toUpperCase() || inferred.unitCode;
  if (!UNITS[unitCode]) unitCode = 'TBC';
  const unitCredits = pick('unitCredits', 'หน่วย') || (unitCode === inferred.unitCode ? inferred.unitCredits : '');
  const unitStatus = pick('unitStatus') || inferred.unitStatus;
  const unitName = pick('unitName') || UNITS[unitCode].name;
  const unitDisplay = pick('unitDisplay') || ((unitCode !== 'TBC' && unitCredits) ? `${unitCredits} ${unitCode}` : 'รอตรวจสอบหน่วย');

  const displayDate = pick('displayDate', 'วันที่', 'วันเดือนปี') || start;
  const tbd = /ยังไม่กำหนด/.test(displayDate);
  if (tbd) end = lastDayOfMonth(monthKey(start)); // วันที่ยังไม่แน่ชัด → ถือว่ากินทั้งเดือน

  const ev = {
    id: pick('id', 'ID') || `ev-${i + 1}`,
    start, end, tbd, displayDate,
    title, group, owner, tag,
    location: pick('location', 'สถานที่').replace('มหาวิทยาลัยของรัฐ', '').trim() || 'รอประกาศ',
    audience: pick('audience', 'กลุ่มเป้าหมาย') || 'นักศึกษา',
    priority: pick('priority', 'ความสำคัญ') || 'ตรวจสอบประกาศ',
    category: pick('category', 'ประเภท'),
    prepare: pick('prepare', 'สิ่งที่ต้องเตรียม') || 'ติดตามประกาศจากผู้จัดกิจกรรม',
    samsUrl: pick('samsUrl') || CONFIG.SAMS_URL,
    unitCode, unitCredits, unitName, unitStatus, unitDisplay,
  };

  // ข้อความสำหรับค้นหา (ไม่รวมลิงก์/หมายเหตุ SAMS เพื่อไม่ให้ทุกรายการตรงกับคำว่า "sams")
  const s = parseISO(start), t = parseISO(end);
  const monthTerms = [s, t].map(d => `${TH_MONTHS[d.getMonth()]} ${TH_SHORT[d.getMonth()]} ${d.getMonth() + 1} ${d.getFullYear() + 543}`).join(' ');
  ev.search = normalizeText([ev.title, ev.group, ev.owner, ev.location, ev.audience, ev.category, ev.tag, ev.prepare, ev.unitDisplay, ev.unitName, ev.unitCode, ev.displayDate, monthTerms].join(' '));
  ev.searchCompact = ev.search.replace(/ /g, '');
  return ev;
}

/** กิจกรรมบังคับ/สำคัญ — ปฏิทินต้นทางไม่มีคอลัมน์บังคับโดยตรง จึงรวมรายการที่ระบุว่า "สำคัญ" และกิจกรรมหลักของนักศึกษา */
function isRequired(e) {
  const { priority, title, tag } = e;
  return priority.includes('สำคัญ') || tag.includes('บังคับ') ||
    ['รายงานตัวนักศึกษาใหม่', 'ตรวจสุขภาพ', 'ปฐมนิเทศ', 'ก้าวแรก', 'ไหว้ครู', 'เตรียมความพร้อมเข้าสู่คณะ', 'ประชุมผู้ปกครอง',
      'กองทุนเงินให้กู้ยืมเพื่อการศึกษา', 'ESS', 'Digital Learning Platform', 'เปิดโลกกิจกรรม', 'รับรายงานตัวนักศึกษาวิชาทหาร',
      'ขอผ่อนผันการตรวจเลือก', 'ฝึกภาค', 'เลือกตั้งผู้นำองค์กรนักศึกษา'].some(k => title.includes(k));
}

/* ---------- โหลดข้อมูล ---------- */
function parseCSV(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); cell = ''; rows.push(row); row = []; }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  const headers = (rows.shift() || []).map(h => h.replace(/^\uFEFF/, '').trim());
  return rows.filter(r => r.some(c => c.trim() !== '')).map(r => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
}

async function fetchTimeout(url, ms, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctl.signal }); } finally { clearTimeout(t); }
}
const cleanList = arr => arr.map(normalizeEvent).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));

async function loadEvents() {
  if (CONFIG.SHEET_CSV_URL) {
    try {
      const r = await fetchTimeout(CONFIG.SHEET_CSV_URL, 8000, { cache: 'no-store' });
      if (r.ok) { const list = cleanList(parseCSV(await r.text())); if (list.length) return list; }
    } catch (err) { console.warn('โหลดจาก Google Sheet ไม่ได้ ใช้ data/events.json แทน', err); }
  }
  const r = await fetchTimeout(CONFIG.EVENTS_URL, 10000, { cache: 'no-cache' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const list = cleanList(await r.json());
  if (!list.length) throw new Error('ไม่พบรายการกิจกรรมในไฟล์ข้อมูล');
  return list;
}

/* =========================================================
   สถานะ/ข้อความวันที่
   ========================================================= */
const isPast = e => e.end < TODAY;

function statusOf(e) {
  if (isPast(e)) return { past: true, label: 'ผ่านไปแล้ว', cls: 'past' };
  if (e.tbd) return { label: 'ยังไม่กำหนดวัน', cls: 'tbd' };
  if (e.start <= TODAY) return { label: e.start === e.end ? 'วันนี้' : 'กำลังดำเนินอยู่', cls: 'now' };
  const d = dayDiff(e.start, TODAY);
  if (d === 1) return { label: 'พรุ่งนี้', cls: 'soon' };
  if (d <= 7) return { label: `อีก ${d} วัน`, cls: 'soon' };
  if (d <= 60) return { label: `อีก ${d} วัน`, cls: 'later' };
  return { label: '', cls: '' };
}

function datePartsOf(e) {
  const s = parseISO(e.start), t = parseISO(e.end);
  if (e.tbd) return { top: '—', bot: TH_SHORT[s.getMonth()], long: false };
  if (e.start === e.end) return { top: String(s.getDate()), bot: TH_SHORT[s.getMonth()], long: false };
  if (s.getMonth() === t.getMonth() && s.getFullYear() === t.getFullYear()) return { top: `${s.getDate()}–${t.getDate()}`, bot: TH_SHORT[s.getMonth()], long: true, tight: false };
  return { top: `${s.getDate()} ${TH_SHORT[s.getMonth()]}`, bot: `– ${t.getDate()} ${TH_SHORT[t.getMonth()]}`, long: true, tight: true };
}

function fullDate(e, withWeekday = false) {
  const s = parseISO(e.start), t = parseISO(e.end);
  if (e.tbd) return `ยังไม่กำหนดวัน (${TH_MONTHS[s.getMonth()]} ${s.getFullYear() + 543})`;
  const y = d => d.getFullYear() + 543;
  if (e.start === e.end) return `${withWeekday ? 'วัน' + TH_DAYS[s.getDay()] + 'ที่ ' : ''}${s.getDate()} ${TH_SHORT[s.getMonth()]} ${y(s)}`;
  if (s.getFullYear() === t.getFullYear()) {
    if (s.getMonth() === t.getMonth()) return `${s.getDate()}–${t.getDate()} ${TH_SHORT[s.getMonth()]} ${y(s)}`;
    return `${s.getDate()} ${TH_SHORT[s.getMonth()]} – ${t.getDate()} ${TH_SHORT[t.getMonth()]} ${y(s)}`;
  }
  return `${s.getDate()} ${TH_SHORT[s.getMonth()]} ${y(s)} – ${t.getDate()} ${TH_SHORT[t.getMonth()]} ${y(t)}`;
}

/* =========================================================
   สถานะแอป
   ========================================================= */
const state = {
  events: [],
  view: 'month',        // month | all | required
  unit: '',             // '' | AD | HD | PD | MD | CD | TBC
  month: '',            // yyyy-mm
  q: '',
  hidePast: pref('hidePast', true),
};

function allMonths() {
  const set = new Set();
  state.events.forEach(e => {
    const end = parseISO(e.end);
    const cur = new Date(parseISO(e.start).getFullYear(), parseISO(e.start).getMonth(), 1);
    while (cur <= end) { set.add(`${cur.getFullYear()}-${pad(cur.getMonth() + 1)}`); cur.setMonth(cur.getMonth() + 1); }
  });
  return [...set].sort();
}
function defaultMonth() {
  const months = allMonths();
  const cur = monthKey(TODAY);
  if (months.includes(cur)) return cur;
  return months.find(m => m >= cur) || months[months.length - 1] || '';
}
const overlapsMonth = (e, key) => e.start <= lastDayOfMonth(key) && e.end >= key + '-01';

function matchesQuery(e, raw) {
  const terms = normalizeText(raw).split(' ').filter(Boolean);
  return terms.length > 0 && terms.every(t => e.search.includes(t) || e.searchCompact.includes(t));
}
const byUnit = list => state.unit ? list.filter(e => e.unitCode === state.unit) : list;

/** รายการที่จะแสดงตามมุมมองปัจจุบัน */
function currentList() {
  let list = state.events;
  let hiddenPast = 0;
  const searching = !!normalizeText(state.q);

  if (searching) list = list.filter(e => matchesQuery(e, state.q));
  else if (state.view === 'month') list = list.filter(e => overlapsMonth(e, state.month));
  else if (state.view === 'required') list = list.filter(isRequired);

  list = byUnit(list);

  if (!searching && state.hidePast) {
    const upcoming = list.filter(e => !isPast(e));
    // เดือนที่ผ่านมาแล้วทั้งเดือน → แสดงทั้งหมดแทนที่จะว่าง
    if (state.view === 'month' ? upcoming.length > 0 : true) { hiddenPast = list.length - upcoming.length; list = upcoming; }
  }
  return { list, hiddenPast, searching };
}

/* =========================================================
   เรนเดอร์
   ========================================================= */
function cardHTML(e, { showDate = false } = {}) {
  const st = statusOf(e);
  const p = datePartsOf(e);
  const prio = e.priority;
  const prioCls = prio.includes('สำคัญมาก') ? 'hot' : prio.includes('สำคัญ') ? 'warn' : '';
  const isLoan = e.group.includes('กองทุน') || e.tag.includes('กยศ');
  const urgentTile = st.cls === 'now' || st.cls === 'soon' ? st.cls : '';
  return `<a class="card u-${e.unitCode}${st.past ? ' is-past' : ''} ${urgentTile}" href="#e=${encodeURIComponent(e.id)}" data-id="${esc(e.id)}">
    <div class="tile${p.long ? ' long' : ''}${p.tight ? ' tight' : ''}"><b>${esc(p.top)}</b><span>${esc(p.bot)}</span></div>
    <div class="card-body">
      <div class="row-top">
        <div class="chips">
          <span class="chip unit">${esc(e.unitDisplay)}</span>
          <span class="chip ${prioCls}">${esc(prio)}</span>
          ${e.category ? `<span class="chip ${isLoan ? 'loan' : ''}">${esc(e.category)}</span>` : ''}
        </div>
        ${st.label ? `<span class="when ${st.cls}">${esc(st.label)}</span>` : ''}
      </div>
      <h3 class="title">${esc(e.title)}</h3>
      <ul class="meta">
        ${showDate ? `<li>${ico('calendar')}<span>${esc(fullDate(e, true))}</span></li>` : ''}
        <li>${ico('pin')}<span>${esc(e.location)}</span></li>
        <li>${ico('users')}<span>${esc(e.audience)}</span></li>
      </ul>
    </div>
  </a>`;
}

function emptyHTML(title, text, action) {
  const btn = action === 'reset' ? '<button type="button" class="btn-ghost" data-action="reset">ล้างตัวกรอง</button>'
    : action === 'showpast' ? '<button type="button" class="btn-ghost" data-action="showpast">แสดงกิจกรรมที่ผ่านแล้ว</button>' : '';
  return `<div class="empty">${ico('empty')}<b>${esc(title)}</b><span>${text}</span>${btn}</div>`;
}

function renderFilters() {
  const chips = ['', 'AD', 'HD', 'PD', 'MD', 'CD', 'TBC'].map(c =>
    `<button type="button" class="fchip ${c ? 'u-' + c : 'all'}" data-unit="${c}" aria-pressed="${state.unit === c}">${c ? `<b>${c === 'TBC' ? '?' : c}</b> ${UNITS[c].short}` : 'ทั้งหมด'}</button>`);
  $('#unitFilters').innerHTML = chips.join('');
}

function renderMonthBar() {
  const months = allMonths();
  const nowKey = monthKey(TODAY);
  const bar = $('#monthBar');
  bar.innerHTML = months.map(k => {
    const [y, m] = k.split('-').map(Number);
    const n = byUnit(state.events).filter(e => overlapsMonth(e, k)).length;
    return `<button type="button" class="pill${k === nowKey ? ' now' : ''}${n ? '' : ' zero'}" data-month="${k}" aria-pressed="${k === state.month}" aria-label="${monthLabel(k)} ${n} กิจกรรม">
      <b>${TH_SHORT[m - 1]} ${String(y + 543).slice(-2)}</b><small>${n ? n + ' รายการ' : 'ไม่มี'}</small></button>`;
  }).join('');
  centerActivePill(false);
}
function centerActivePill(smooth = true) {
  const bar = $('#monthBar'), el = bar.querySelector('[aria-pressed="true"]');
  if (!el || bar.hidden) return;
  bar.scrollTo({ left: el.offsetLeft - (bar.clientWidth - el.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
}

function renderNext() {
  const sec = $('#upNext');
  const show = state.view === 'month' && !normalizeText(state.q);
  const cands = byUnit(state.events)
    .filter(e => !isPast(e) && !e.tbd)
    .sort((a, b) => (a.start < TODAY ? TODAY : a.start).localeCompare(b.start < TODAY ? TODAY : b.start) || (dayDiff(a.end, a.start) - dayDiff(b.end, b.start)))
    .slice(0, 6);
  if (!show || !cands.length) { sec.hidden = true; return; }
  sec.hidden = false;
  $('#upNextSub').textContent = 'เลื่อนดู →';
  $('#upNextRow').innerHTML = cands.map((e, i) => {
    const st = statusOf(e);
    return `<a class="next-card u-${e.unitCode}${i === 0 ? ' first' : ''}" href="#e=${encodeURIComponent(e.id)}" data-id="${esc(e.id)}">
      <div class="next-top"><span class="when ${st.cls}">${esc(st.label || fullDate(e))}</span><span class="chip unit">${esc(e.unitDisplay)}</span></div>
      <h3>${esc(e.title)}</h3>
      <ul class="meta">
        <li>${ico('calendar')}<span>${esc(fullDate(e))}</span></li>
        <li>${ico('pin')}<span>${esc(e.location)}</span></li>
      </ul></a>`;
  }).join('');
}

function renderList() {
  const { list, hiddenPast, searching } = currentList();
  const box = $('#list');
  const notice = $('#notice');
  const month = state.view === 'month' && !searching;

  // แถบสรุป (บรรทัดหลัก + บรรทัดรอง)
  let main, subs = [];
  if (searching) { main = `พบ ${list.length} กิจกรรม`; subs.push(`สำหรับ “${state.q.trim()}”`); }
  else if (month) { main = monthLabel(state.month); subs.push(`${list.length} กิจกรรม`); }
  else if (state.view === 'required') { main = 'กิจกรรมบังคับ/สำคัญ'; subs.push(`${list.length} รายการ`); }
  else { main = 'กิจกรรมทั้งหมด'; subs.push(`${list.length} รายการ`); }
  if (hiddenPast) subs.push(`ซ่อนที่ผ่านแล้ว ${hiddenPast}`);
  $('#summary').innerHTML = `<b>${esc(main)}</b><small>${esc(subs.join(' · '))}</small>`;

  // ข้อความแนะนำในมุมมอง "บังคับ"
  if (state.view === 'required' && !searching) {
    notice.hidden = false;
    notice.innerHTML = `${ico('info')}<span>รวมกิจกรรมที่ปฏิทินระบุว่า “สำคัญ” และกิจกรรมหลักของนักศึกษา เช่น ปฐมนิเทศ ไหว้ครู ตรวจสุขภาพ ปฏิทินต้นทางไม่ได้แยกกิจกรรมบังคับโดยตรง โปรดตรวจสอบประกาศหรือสอบถามอาจารย์ที่ปรึกษาอีกครั้ง</span>`;
  } else notice.hidden = true;

  // เนื้อหา
  if (!list.length) {
    const resetAct = state.unit ? 'reset' : '';
    box.innerHTML = searching
      ? emptyHTML('ไม่พบกิจกรรมที่ตรงกับคำค้น', 'ลองค้นด้วยคำสั้น ๆ เช่น “กยศ” “ปฐมนิเทศ” “คณะ” หรือ “หอพัก”', resetAct)
      : state.view === 'month'
        ? emptyHTML('เดือนนี้ยังไม่มีกิจกรรม', state.unit ? 'ลองเปลี่ยนหน่วยกิจกรรม หรือเลือกเดือนอื่น' : 'เลือกเดือนอื่นจากแถบด้านบน', resetAct)
        : emptyHTML('ไม่มีกิจกรรมที่กำลังจะถึง', 'กิจกรรมในหมวดนี้ผ่านไปแล้วทั้งหมด หรือไม่มีรายการตรงกับตัวกรอง', state.hidePast ? 'showpast' : resetAct);
  } else if (month || searching) {
    box.innerHTML = list.map(e => cardHTML(e, { showDate: searching })).join('');
  } else {
    // จัดกลุ่มตามเดือนที่เริ่ม
    let html = '', cur = '', count = 0, buf = '';
    const flush = () => { if (cur) html += `<h2 class="group-h">${esc(monthLabel(cur))}<span>${count}</span></h2>${buf}`; };
    list.forEach(e => {
      const k = monthKey(e.start);
      if (k !== cur) { flush(); cur = k; count = 0; buf = ''; }
      count++; buf += cardHTML(e);
    });
    flush();
    box.innerHTML = html;
  }
  box.setAttribute('aria-busy', 'false');
}

function renderChrome() {
  const searching = !!normalizeText(state.q);
  $('#monthBar').hidden = !(state.view === 'month' && !searching);
  $('#hidePastWrap').hidden = searching;
  $('#hidePast').checked = state.hidePast;
  $$('.dock-item[data-view]').forEach(b => {
    if (b.dataset.view === state.view && !searching) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#qClear').hidden = !$('#q').value;
}

function render() {
  renderFilters();
  renderMonthBar();
  renderNext();
  renderChrome();
  renderList();
  centerActivePill(false);
}

/* =========================================================
   ผู้ใช้โต้ตอบ
   ========================================================= */
function setView(view) {
  state.view = view;
  state.q = ''; $('#q').value = '';
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function setUnit(code) { state.unit = state.unit === code ? '' : code; render(); }
function setMonth(key) { state.month = key; render(); centerActivePill(true); }
function resetFilters() { state.unit = ''; state.q = ''; $('#q').value = ''; render(); }

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ---------- รายละเอียด (bottom sheet) ---------- */
const sheet = $('#sheet');
let openId = null;

function sheetHTML(e) {
  const st = statusOf(e);
  const prio = e.priority;
  const prioCls = prio.includes('สำคัญมาก') ? 'hot' : prio.includes('สำคัญ') ? 'warn' : '';
  const credits = e.unitCode !== 'TBC' && e.unitCredits ? e.unitCredits : '?';
  const rows = [
    ['calendar', 'วัน/เวลา', fullDate(e, true) + (st.label && !st.past ? ` · ${st.label}` : st.past ? ' · ผ่านไปแล้ว' : '')],
    ['pin', 'สถานที่', e.location],
    ['users', 'กลุ่มเป้าหมาย', e.audience],
    ['building', 'ผู้รับผิดชอบ', e.owner || e.group],
    ['clipboard', 'ควรเตรียม', e.prepare],
  ].filter(r => r[2]);
  return `
    <div class="chips">
      <span class="chip unit u-${e.unitCode}">${esc(e.unitDisplay)}</span>
      <span class="chip ${prioCls}">${esc(prio)}</span>
      ${e.category ? `<span class="chip">${esc(e.category)}</span>` : ''}
    </div>
    <h2 id="sheetTitle">${esc(e.title)}</h2>
    <dl class="rows">${rows.map(([ic, k, v]) => `<div class="row">${ico(ic)}<div><dt>${k}</dt><dd>${esc(v)}</dd></div></div>`).join('')}</dl>
    <div class="unit-box u-${e.unitCode}">
      <div class="unit-big"><b${String(credits).length > 2 ? ' class="sm"' : ''}>${esc(credits)}</b><span>${e.unitCode === 'TBC' ? 'SAMS' : esc(e.unitCode)}</span></div>
      <div><b class="name">${esc(e.unitName)}</b><p>${esc(e.unitStatus)}</p></div>
    </div>`;
}

function actionsHTML(e) {
  const cal = e.tbd ? '' : `
    <a class="btn primary" href="${esc(calendarUrl(e))}" target="_blank" rel="noopener">${ico('calendar-plus')}เพิ่มลง Google Calendar</a>`;
  const ics = e.tbd ? '' : `<button type="button" class="btn" data-action="ics">${ico('download')}ไฟล์ .ics</button>`;
  return `${cal}${ics}
    <button type="button" class="btn" data-action="share">${ico('share')}แชร์</button>
    <a class="btn" href="${esc(e.samsUrl || CONFIG.SAMS_URL)}" target="_blank" rel="noopener">${ico('external')}SAMS</a>`;
}

function openDetail(id, { push = true } = {}) {
  const e = state.events.find(x => String(x.id) === String(id));
  if (!e) return false;
  openId = e.id;
  $('#sheetBody').innerHTML = sheetHTML(e);
  $('#sheetActions').innerHTML = actionsHTML(e);
  // ถ้าไม่มีปุ่มปฏิทิน (วันที่ไม่กำหนด) ให้จัดปุ่มเหลือ 2 ช่อง
  $('#sheetActions').style.gridTemplateColumns = e.tbd ? 'repeat(2, 1fr)' : '';
  $('#sheetBody').scrollTop = 0;
  if (!sheet.open) { sheet.showModal(); document.documentElement.classList.add('lock'); }
  if (push) history.pushState({ sheet: e.id }, '', '#e=' + encodeURIComponent(e.id));
  return true;
}
sheet.addEventListener('close', () => {
  document.documentElement.classList.remove('lock');
  openId = null;
  if (history.state && history.state.sheet) history.back();
  else if (location.hash.startsWith('#e=')) history.replaceState(null, '', location.pathname + location.search);
});
sheet.addEventListener('click', ev => { if (ev.target === sheet) sheet.close(); });
$('#sheetClose').addEventListener('click', () => sheet.close());
window.addEventListener('popstate', () => {
  const m = /^#e=(.+)$/.exec(location.hash);
  if (sheet.open && !m) sheet.close();
  else if (!sheet.open && m) openDetail(decodeURIComponent(m[1]), { push: false });
});

/* ---------- ปฏิทิน ---------- */
function calendarUrl(e) {
  const d = s => s.replace(/-/g, '');
  const p = new URLSearchParams({
    action: 'TEMPLATE',
    text: e.title,
    dates: `${d(e.start)}/${d(addDays(e.end, 1))}`, // วันสิ้นสุดของ all-day event เป็นแบบ exclusive
    details: `${e.prepare}\n\nหน่วยกิจกรรม: ${e.unitDisplay} (${e.unitName}) — ${e.unitStatus}\nตรวจสอบหน่วยจริง: ${e.samsUrl}`,
    location: e.location,
  });
  return 'https://calendar.google.com/calendar/render?' + p.toString();
}

function icsEscape(s) { return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold(line) {
  const enc = new TextEncoder();
  let out = '', cur = '', bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > 73) { out += cur + '\r\n '; cur = ''; bytes = 1; }
    cur += ch; bytes += b;
  }
  return out + cur;
}
function buildICS(e) {
  const d = s => s.replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//RMUTI Chem Activities//TH', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${e.id}@rmuti-chem-activities`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${d(e.start)}`,
    `DTEND;VALUE=DATE:${d(addDays(e.end, 1))}`,
    `SUMMARY:${icsEscape(e.title)}`,
    `LOCATION:${icsEscape(e.location)}`,
    `DESCRIPTION:${icsEscape(`${e.prepare}\nหน่วยกิจกรรม: ${e.unitDisplay} (${e.unitName}) — ${e.unitStatus}`)}`,
    'END:VEVENT', 'END:VCALENDAR',
  ];
  return lines.map(icsFold).join('\r\n') + '\r\n';
}
function downloadICS(e) {
  const url = URL.createObjectURL(new Blob([buildICS(e)], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `${e.id}.ics` });
  document.body.append(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 1500);
  toast('ดาวน์โหลดไฟล์ปฏิทินแล้ว');
}

async function shareEvent(e) {
  const url = location.origin + location.pathname + '#e=' + encodeURIComponent(e.id);
  const text = `${e.title}\n${fullDate(e)} · ${e.location}`;
  if (navigator.share) {
    try { await navigator.share({ title: e.title, text, url }); return; } catch (err) { if (err && err.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.writeText(`${text}\n${url}`); toast('คัดลอกลิงก์แล้ว'); }
  catch {
    const ta = Object.assign(document.createElement('textarea'), { value: `${text}\n${url}` });
    ta.style.cssText = 'position:fixed;opacity:0'; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); toast('คัดลอกลิงก์แล้ว'); } catch { toast('คัดลอกไม่สำเร็จ'); }
    ta.remove();
  }
}

/* ---------- ผูกเหตุการณ์ ---------- */
document.addEventListener('click', ev => {
  const t = ev.target;
  const card = t.closest('a.card, a.next-card');
  if (card) {
    if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.button === 1) return;
    ev.preventDefault(); openDetail(card.dataset.id); return;
  }
  const view = t.closest('[data-view]'); if (view) { setView(view.dataset.view); return; }
  const unit = t.closest('[data-unit]'); if (unit) { setUnit(unit.dataset.unit); return; }
  const month = t.closest('[data-month]'); if (month) { setMonth(month.dataset.month); return; }
  const act = t.closest('[data-action]');
  if (act) {
    const e = state.events.find(x => x.id === openId);
    if (act.dataset.action === 'reset') resetFilters();
    else if (act.dataset.action === 'showpast') { state.hidePast = false; setPref('hidePast', false); render(); }
    else if (act.dataset.action === 'ics' && e) downloadICS(e);
    else if (act.dataset.action === 'share' && e) shareEvent(e);
  }
});

const qInput = $('#q');
let qTimer;
qInput.addEventListener('input', () => {
  clearTimeout(qTimer);
  qTimer = setTimeout(() => { state.q = qInput.value; renderChrome(); renderNext(); renderList(); }, 80);
  $('#qClear').hidden = !qInput.value;
});
qInput.addEventListener('keydown', ev => {
  if (ev.key === 'Enter') qInput.blur();
  if (ev.key === 'Escape') { qInput.value = ''; qInput.dispatchEvent(new Event('input')); }
});
$('#qClear').addEventListener('click', () => { qInput.value = ''; qInput.dispatchEvent(new Event('input')); qInput.focus(); });
$('#hidePast').addEventListener('change', ev => { state.hidePast = ev.target.checked; setPref('hidePast', state.hidePast); renderList(); });

// เปลี่ยนวันแล้วกลับมาเปิดแอป → คำนวณ "วันนี้" ใหม่
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.events.length) return;
  const t = todayISO();
  if (t !== TODAY) { TODAY = t; render(); }
});

/* ---------- เริ่มทำงาน ---------- */
async function init() {
  try {
    state.events = await loadEvents();
    state.month = defaultMonth();
    render();
    const m = /^#e=(.+)$/.exec(location.hash);
    if (m) openDetail(decodeURIComponent(m[1]), { push: false });
  } catch (err) {
    console.error(err);
    $('#list').setAttribute('aria-busy', 'false');
    $('#list').innerHTML = `<div class="empty">${ico('empty')}<b>โหลดข้อมูลกิจกรรมไม่สำเร็จ</b><span>ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง</span><button type="button" class="btn-ghost" id="retry">ลองใหม่</button></div>`;
    $('#retry').addEventListener('click', () => location.reload());
    $('#summary').textContent = '';
    $('#monthBar').hidden = true;
    $('#hidePastWrap').hidden = true;
  }
}

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* ไม่เป็นไร ใช้งานแบบปกติได้ */ }));
}
init();
