'use strict';

const http = require('http');
const crypto = require('crypto');

const PORT = Number(process.env.PORT || 8787);
const CHANNEL_SECRET = process.env.LINE_CHANNEL_SECRET || '';
const ACCESS_TOKEN = process.env.LINE_CHANNEL_ACCESS_TOKEN || '';
const ALLOWED_USER_ID = process.env.LINE_ALLOWED_USER_ID || '';
const BOT_API_KEY = process.env.BOT_API_KEY || '';
const DEFAULT_BOT_ID = process.env.DEFAULT_BOT_ID || 'main';
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || 'https://websea01.rayrag.com';

const commands = new Map();
const statuses = new Map();
let commandSeq = 0;

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': ALLOWED_ORIGIN, 'Vary': 'Origin' });
  res.end(JSON.stringify(data));
}

function readRaw(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > 1024 * 1024) { reject(new Error('body too large')); req.destroy(); return; }
      parts.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(parts)));
    req.on('error', reject);
  });
}

function validLineSignature(raw, signature) {
  if (!CHANNEL_SECRET || !signature) return false;
  const expected = crypto.createHmac('sha256', CHANNEL_SECRET).update(raw).digest('base64');
  const a = Buffer.from(expected), b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function lineMessage(endpoint, body) {
  if (!ACCESS_TOKEN) throw new Error('LINE_CHANNEL_ACCESS_TOKEN is missing');
  const response = await fetch(`https://api.line.me/v2/bot/message/${endpoint}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${ACCESS_TOKEN}` },
    body: JSON.stringify(body)
  });
  if (!response.ok) throw new Error(`LINE API ${response.status}: ${await response.text()}`);
}

const reply = (replyToken, text) => lineMessage('reply', { replyToken, messages: [{ type: 'text', text: String(text).slice(0, 5000) }] });
const push = (to, text) => lineMessage('push', { to, messages: [{ type: 'text', text: String(text).slice(0, 5000) }] });

function formatStatus(botId) {
  const row = statuses.get(botId);
  if (!row) return `ยังไม่ได้รับสถานะจากบอท “${botId}”`;
  const s = row.status, hp = s.maxHp ? Math.round(s.hp / s.maxHp * 100) : 0;
  const sp = s.maxSp ? Math.round(s.sp / s.maxSp * 100) : 0;
  const weight = s.maxWeight ? Math.round(s.weight / s.maxWeight * 100) : 0;
  const pos = s.x == null ? '' : ` (${s.x},${s.y})`;
  return [
    `${s.enabled ? '▶️ ทำงาน' : '⏹️ หยุด'} · ${s.connected ? 'ออนไลน์' : 'ออฟไลน์'}${s.dead ? ' · ☠️ ตาย' : ''}`,
    `ตัวละคร: ${s.character || '-'}`,
    `แผนที่: ${s.map || '-'}${pos}`,
    `HP ${s.hp}/${s.maxHp} (${hp}%) · SP ${s.sp}/${s.maxSp} (${sp}%)`,
    `น้ำหนัก ${s.weight}/${s.maxWeight} (${weight}%) · ${Number(s.zeny || 0).toLocaleString()}z`,
    `งาน: ${s.task || '-'} · เป้าหมาย: ${s.target || '-'} · มอน ${s.monsters || 0}`,
    `อัปเดต: ${new Date(row.receivedAt).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' })}`
  ].join('\n');
}

function normalizeCommand(text) {
  const aliases = new Map([
    ['สถานะ', 'status'], ['เริ่ม', 'start'], ['หยุด', 'stop'], ['กลับเมือง', 'town'],
    ['ฝากของ', 'storage'], ['ซื้อของ', 'restock'], ['แมพล็อก', 'teleport'], ['ช่วยเหลือ', 'help']
  ]);
  const value = String(text || '').trim().toLowerCase();
  return aliases.get(value) || value;
}

async function handleWebhook(req, res, raw) {
  if (!validLineSignature(raw, req.headers['x-line-signature'])) return json(res, 401, { error: 'invalid signature' });
  let payload;
  try { payload = JSON.parse(raw.toString('utf8')); } catch { return json(res, 400, { error: 'invalid json' }); }
  json(res, 200, { ok: true });
  for (const event of payload.events || []) {
    if (event.type !== 'message' || event.message?.type !== 'text' || !event.replyToken) continue;
    const userId = event.source?.userId || '';
    if (!ALLOWED_USER_ID || userId !== ALLOWED_USER_ID) {
      try { await reply(event.replyToken, `บัญชีนี้ไม่ได้รับอนุญาต\nUser ID: ${userId || '-'}`); } catch (e) { console.error(e); }
      continue;
    }
    const command = normalizeCommand(event.message.text);
    try {
      if (command === 'status') await reply(event.replyToken, formatStatus(DEFAULT_BOT_ID));
      else if (command === 'help') await reply(event.replyToken, 'คำสั่ง: status, start, stop, town, storage, restock, teleport');
      else if (['start', 'stop', 'town', 'storage', 'restock', 'teleport'].includes(command)) {
        const queue = commands.get(DEFAULT_BOT_ID) || [];
        queue.push({ id: `${Date.now()}-${++commandSeq}`, text: command, userId, createdAt: Date.now() });
        commands.set(DEFAULT_BOT_ID, queue.slice(-20));
        await reply(event.replyToken, `รับคำสั่ง “${command}” แล้ว รอ Chrome Bot ดำเนินการ`);
      } else await reply(event.replyToken, 'ไม่รู้จักคำสั่ง พิมพ์ help เพื่อดูรายการ');
    } catch (e) { console.error('LINE reply failed', e); }
  }
}

async function handleBotPoll(req, res, raw) {
  if (!BOT_API_KEY || req.headers.authorization !== `Bearer ${BOT_API_KEY}`) return json(res, 401, { error: 'unauthorized' });
  let body;
  try { body = JSON.parse(raw.toString('utf8')); } catch { return json(res, 400, { error: 'invalid json' }); }
  const botId = String(body.botId || DEFAULT_BOT_ID).slice(0, 80);
  if (body.status) statuses.set(botId, { status: body.status, receivedAt: Date.now() });
  const notifications = [];
  if (body.event) notifications.push(`[${botId}] ${body.event}`);
  if (body.result?.text) notifications.push(`[${botId}] ${body.result.text}`);
  if (ALLOWED_USER_ID) for (const text of notifications) push(ALLOWED_USER_ID, text).catch(e => console.error('LINE push failed', e));
  const queue = commands.get(botId) || [];
  const command = queue.shift() || null; commands.set(botId, queue);
  json(res, 200, { ok: true, command });
}

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN, 'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin'
    }); return res.end();
  }
  if (req.method === 'GET' && req.url === '/health') return json(res, 200, { ok: true, bots: [...statuses.keys()] });
  let raw;
  try { raw = await readRaw(req); } catch (e) { return json(res, 413, { error: e.message }); }
  if (req.method === 'POST' && req.url === '/webhook') return handleWebhook(req, res, raw);
  if (req.method === 'POST' && req.url === '/api/bot/poll') return handleBotPoll(req, res, raw);
  json(res, 404, { error: 'not found' });
});

if (![CHANNEL_SECRET, ACCESS_TOKEN, ALLOWED_USER_ID, BOT_API_KEY].every(Boolean))
  console.warn('WARNING: configure LINE_CHANNEL_SECRET, LINE_CHANNEL_ACCESS_TOKEN, LINE_ALLOWED_USER_ID and BOT_API_KEY');
server.listen(PORT, () => console.log(`LINE Bridge listening on http://0.0.0.0:${PORT}`));

