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

const TH_DAY_SHORT = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
function shortDate(e) {
  const s = parseISO(e.start), t = parseISO(e.end);
  if (e.tbd) return `ยังไม่กำหนดวัน (${TH_SHORT[s.getMonth()]})`;
  if (e.start === e.end) return `${TH_DAY_SHORT[s.getDay()]} ${s.getDate()} ${TH_SHORT[s.getMonth()]}`;
  if (s.getMonth() === t.getMonth() && s.getFullYear() === t.getFullYear()) return `${s.getDate()}–${t.getDate()} ${TH_SHORT[s.getMonth()]}`;
  return `${s.getDate()} ${TH_SHORT[s.getMonth()]} – ${t.getDate()} ${TH_SHORT[t.getMonth()]}`;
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

  if (!searching && state.view !== 'month' && state.hidePast) {
    const upcoming = list.filter(e => !isPast(e));
    hiddenPast = list.length - upcoming.length;
    list = upcoming;
  }
  return { list, hiddenPast, searching };
}

/* =========================================================
   เรนเดอร์
   ========================================================= */
/** ข้อความหน่วย เช่น "HD สุขภาพ · 4 หน่วย" */
function unitText(e) {
  if (e.unitCode === 'TBC') return 'รอตรวจสอบหน่วย';
  const credits = e.unitCredits ? ` · ${e.unitCredits} หน่วย` : '';
  return `${e.unitCode} ${UNITS[e.unitCode].short}${credits}`;
}

function cardHTML(e, { showDate = false } = {}) {
  const st = statusOf(e);
  const hot = e.priority.includes('สำคัญมาก') ? '<span class="hot"> · สำคัญมาก</span>' : '';
  return `<a class="card u-${e.unitCode}${st.past ? ' is-past' : ''}" href="#e=${encodeURIComponent(e.id)}" data-id="${esc(e.id)}">
    <div class="card-top"><span class="uchip">${esc(unitText(e))}</span>${st.label ? `<span class="when ${st.cls}">${esc(st.label)}</span>` : ''}</div>
    <p class="date">${esc(showDate ? fullDate(e) : shortDate(e))}${hot}</p>
    <h3 class="title">${esc(e.title)}</h3>
    <p class="meta">${esc(e.location)}</p>
  </a>`;
}

function emptyHTML(title, text, action) {
  const btn = action === 'reset' ? '<button type="button" class="btn-ghost" data-action="reset">ล้างตัวกรอง</button>'
    : action === 'showpast' ? '<button type="button" class="btn-ghost" data-action="showpast">แสดงกิจกรรมที่ผ่านแล้ว</button>' : '';
  return `<div class="empty"><b>${esc(title)}</b><span>${text}</span>${btn}</div>`;
}

function renderUnits() {
  const btn = (code, big, small) => `<button type="button" class="ubtn ${code ? 'u-' + code : 'all'}" data-unit="${code}" aria-pressed="${state.unit === code}"><b>${big}</b>${small ? `<small>${small}</small>` : ''}</button>`;
  $('#unitBtns').innerHTML = btn('', 'ทั้งหมด', '') + ['AD', 'HD', 'PD', 'MD', 'CD'].map(c => btn(c, c, UNITS[c].short)).join('');
}

function renderMonthNav() {
  const months = allMonths();
  const sel = $('#monthSelect');
  sel.innerHTML = months.map(k => `<option value="${k}">${esc(monthLabel(k))}</option>`).join('');
  sel.value = state.month;
  const i = months.indexOf(state.month);
  $('#prevM').disabled = i <= 0;
  $('#nextM').disabled = i < 0 || i >= months.length - 1;
}

function renderList() {
  const { list, hiddenPast, searching } = currentList();
  const box = $('#list');
  const notice = $('#notice');
  const month = state.view === 'month' && !searching;

  let text;
  if (searching) text = `พบ ${list.length} กิจกรรมสำหรับ “${state.q.trim()}”`;
  else if (month) text = `${list.length} กิจกรรมในเดือนนี้`;
  else if (state.view === 'required') text = `กิจกรรมบังคับ/สำคัญ ${list.length} รายการ`;
  else text = `กิจกรรมทั้งหมด ${list.length} รายการ`;
  if (state.unit && UNITS[state.unit]) text += ` · ด้าน ${state.unit} ${UNITS[state.unit].name}`;
  if (hiddenPast) text += ` · ซ่อนที่ผ่านแล้ว ${hiddenPast}`;
  $('#summary').textContent = text;

  if (state.view === 'required' && !searching) {
    notice.hidden = false;
    notice.innerHTML = '<span>รวมกิจกรรมที่ปฏิทินระบุว่า “สำคัญ” และกิจกรรมหลักของนักศึกษา เช่น ปฐมนิเทศ ไหว้ครู ตรวจสุขภาพ ปฏิทินต้นทางไม่ได้แยกกิจกรรมบังคับโดยตรง โปรดตรวจสอบประกาศหรือสอบถามอาจารย์ที่ปรึกษาอีกครั้ง</span>';
  } else notice.hidden = true;

  if (!list.length) {
    const resetAct = state.unit ? 'reset' : '';
    box.innerHTML = searching
      ? emptyHTML('ไม่พบกิจกรรมที่ตรงกับคำค้น', 'ลองค้นด้วยคำสั้น ๆ เช่น “กยศ” “ปฐมนิเทศ” “คณะ” หรือ “หอพัก”', resetAct)
      : month
        ? emptyHTML('เดือนนี้ยังไม่มีกิจกรรม', state.unit ? 'ลองเปลี่ยนหน่วยกิจกรรม หรือเลือกเดือนอื่น' : 'เลือกเดือนอื่นจากด้านบน', resetAct)
        : emptyHTML('ไม่มีกิจกรรมที่กำลังจะถึง', 'กิจกรรมในหมวดนี้ผ่านไปแล้วทั้งหมด หรือไม่มีรายการตรงกับตัวกรอง', state.hidePast ? 'showpast' : resetAct);
  } else if (month || searching) {
    box.innerHTML = list.map(e => cardHTML(e, { showDate: searching })).join('');
  } else {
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
  const month = state.view === 'month' && !searching;
  $('#monthNav').hidden = !month;
  $('#hidePastWrap').hidden = month || searching;
  $('#hidePast').checked = state.hidePast;
  $$('.dock-item[data-view]').forEach(b => {
    if (b.dataset.view === state.view && !searching) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  $('#qClear').hidden = !$('#q').value;
}

function render() {
  renderUnits();
  renderMonthNav();
  renderChrome();
  renderList();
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
function setUnit(code) { state.unit = code; render(); }
function setMonth(key) { state.month = key; render(); }
function stepMonth(d) { const m = allMonths(); const i = m.indexOf(state.month) + d; if (i >= 0 && i < m.length) setMonth(m[i]); }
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
  const known = e.unitCode !== 'TBC';
  const credits = known && e.unitCredits ? e.unitCredits : '';
  const rows = [
    ['วัน/เวลา', fullDate(e, true) + (st.past ? ' · ผ่านไปแล้ว' : st.label ? ` · ${st.label}` : '')],
    ['สถานที่', e.location],
    ['กลุ่มเป้าหมาย', e.audience],
    ['ผู้รับผิดชอบ', e.owner || e.group],
    ['ควรเตรียม', e.prepare],
  ].filter(r => r[1]);
  const sub = [e.priority, e.category].filter(Boolean).join(' · ');
  return `
    <h2 id="sheetTitle">${esc(e.title)}</h2>
    ${sub ? `<p class="sheet-tags">${esc(sub)}</p>` : ''}
    <div class="unit-box u-${e.unitCode}">
      <p class="unit-lead">${known ? 'กิจกรรมนี้ให้หน่วยด้าน' : 'ยังไม่ทราบหน่วยกิจกรรม'}</p>
      <p class="unit-main"><b>${esc(known ? e.unitCode : '?')}</b> ${esc(known ? e.unitName : 'รอตรวจสอบ')}</p>
      ${credits ? `<p class="unit-credit"><b>${esc(credits)}</b> หน่วย</p>` : ''}
      <p class="unit-note">${esc(e.unitStatus)}</p>
    </div>
    <dl class="rows">${rows.map(([k, v]) => `<div class="row"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>`;
}

function actionsHTML(e) {
  const cal = e.tbd ? '' : `<a class="btn primary" href="${esc(calendarUrl(e))}" target="_blank" rel="noopener">เพิ่มลง Google Calendar</a>`;
  const ics = e.tbd ? '' : '<button type="button" class="btn" data-action="ics">ไฟล์ .ics</button>';
  return `${cal}${ics}
    <button type="button" class="btn" data-action="share">แชร์</button>
    <a class="btn" href="${esc(e.samsUrl || CONFIG.SAMS_URL)}" target="_blank" rel="noopener">เปิด SAMS</a>`;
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
  const unit = t.closest('[data-unit]'); if (unit) { setUnit(state.unit === unit.dataset.unit ? '' : unit.dataset.unit); return; }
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
  qTimer = setTimeout(() => { state.q = qInput.value; renderChrome(); renderList(); }, 80);
  $('#qClear').hidden = !qInput.value;
});
qInput.addEventListener('keydown', ev => {
  if (ev.key === 'Enter') qInput.blur();
  if (ev.key === 'Escape') { qInput.value = ''; qInput.dispatchEvent(new Event('input')); }
});
$('#qClear').addEventListener('click', () => { qInput.value = ''; qInput.dispatchEvent(new Event('input')); qInput.focus(); });
$('#monthSelect').addEventListener('change', ev => setMonth(ev.target.value));
$('#prevM').addEventListener('click', () => stepMonth(-1));
$('#nextM').addEventListener('click', () => stepMonth(1));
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
    const box = $('#list');
    if (box) {
      box.setAttribute('aria-busy', 'false');
      box.innerHTML = `<div class="empty"><b>โหลดข้อมูลกิจกรรมไม่สำเร็จ</b><span>ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่อีกครั้ง</span><button type="button" class="btn-ghost" id="retry">ลองใหม่</button><span class="err-detail">${esc(err && err.message ? err.message : err)}</span></div>`;
      $('#retry')?.addEventListener('click', () => location.reload());
    }
    const hide = sel => { const el = $(sel); if (el) el.hidden = true; };
    ['#monthNav', '#hidePastWrap', '#unitBtns'].forEach(hide);
    const sm = $('#summary'); if (sm) sm.textContent = '';
  }
}

if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => { /* ไม่เป็นไร ใช้งานแบบปกติได้ */ }));
}
init();
