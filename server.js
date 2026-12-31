/**
 * CrewFlow — Real Backend Server (Node.js + Express)
 * -------------------------------------------------
 * To run this on your computer:
 *   1. Put `server.js` and `crewflow.html` in the same folder.
 *   2. Open your terminal (cmd) in that folder and run:
 *        npm init -y
 *        npm install express twilio
 *   3. Start the server:
 *        node server.js
 *   4. Open in your browser:
 *        http://localhost:3000/owner
 *        http://localhost:3000/worker/Mike
 *        http://localhost:3000/pay/1041
 */

const express = require('express');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const twilio = require('twilio');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_DIR = path.join(__dirname, 'data');
const ACCOUNTS_FILE = path.join(DATA_DIR, 'accounts.json');

// Ensure data directory exists
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Parse JSON and URL-encoded bodies (allow larger limit for base64 photos)
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

// Optional Twilio SMS setup (reads from Railway Environment Variables)
const TWILIO_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_TOKEN = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_FROM = process.env.TWILIO_PHONE_NUMBER;
const smsClient = (TWILIO_SID && TWILIO_TOKEN) ? twilio(TWILIO_SID, TWILIO_TOKEN) : null;

async function sendRealSms(to, body) {
  if (!smsClient || !TWILIO_FROM || !to) {
    console.log(`[SMS skipped - configure Twilio env vars] To: ${to} | ${body}`);
    return false;
  }
  try {
    // Normalize US numbers to E.164 (+1XXXXXXXXXX) if needed
    const digits = String(to).replace(/\D/g, '');
    const formattedTo = to.startsWith('+') ? to : (digits.length === 10 ? `+1${digits}` : `+${digits}`);
    await smsClient.messages.create({ from: TWILIO_FROM, to: formattedTo, body });
    console.log(`✅ Real SMS sent to ${formattedTo}`);
    return true;
  } catch (err) {
    console.error('SMS send error:', err.message);
    return false;
  }
}

// Helper: Load all business accounts
function loadAccounts() {
  try {
    if (!fs.existsSync(ACCOUNTS_FILE)) {
      fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify([], null, 2));
      return [];
    }
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
  } catch (err) {
    console.error('Error reading accounts.json:', err);
    return [];
  }
}

// Helper: Save all business accounts
function saveAccounts(accounts) {
  try {
    fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
  } catch (err) {
    console.error('Error writing accounts.json:', err);
  }
}

// Helper: Each business gets its own isolated jobs file
function getJobsFile(bizId) {
  const safeId = String(bizId || 'default').replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(DATA_DIR, `jobs_${safeId}.json`);
}

function loadJobs(bizId) {
  const file = getJobsFile(bizId);
  try {
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, JSON.stringify([], null, 2));
      return [];
    }
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error('Error reading jobs file:', err);
    return [];
  }
}

function saveJobs(bizId, jobs) {
  const file = getJobsFile(bizId);
  try {
    fs.writeFileSync(file, JSON.stringify(jobs, null, 2));
  } catch (err) {
    console.error('Error writing jobs file:', err);
  }
}

// Helper: Get business ID from header or query param
function getBizId(req) {
  return req.headers['x-biz-id'] || req.query.biz || null;
}

// --- MULTI-BUSINESS AUTH ENDPOINTS ---
app.get('/api/settings', (req, res) => {
  const bizId = getBizId(req);
  if (!bizId) {
    return res.json({ setupComplete: false, businessName: 'CrewFlow', workers: [] });
  }
  const accounts = loadAccounts();
  const acc = accounts.find(a => a.id === bizId);
  if (!acc) {
    return res.json({ setupComplete: false, businessName: 'CrewFlow', workers: [] });
  }
  res.json({
    id: acc.id,
    setupComplete: true,
    businessName: acc.businessName,
    phone: acc.phone,
    email: acc.email,
    workers: acc.workers || []
  });
});

// Sign up a brand-new business (always starts with 0 jobs and 0 workers)
app.post('/api/setup', (req, res) => {
  const { businessName, phone, email, password } = req.body;
  if (!businessName || !email || !password) {
    return res.status(400).json({ error: 'Business name, email, and password are required.' });
  }
  const accounts = loadAccounts();
  const cleanEmail = email.trim().toLowerCase();
  if (accounts.some(a => a.email === cleanEmail)) {
    return res.status(409).json({ error: 'An account with this email already exists. Please sign in.' });
  }

  const newAcc = {
    id: crypto.randomBytes(6).toString('hex'),
    businessName: businessName.trim(),
    phone: (phone || '').trim(),
    email: cleanEmail,
    password: password,
    workers: [],
    createdAt: new Date().toISOString()
  };
  accounts.push(newAcc);
  saveAccounts(accounts);
  // Explicitly initialize an empty jobs file for this new boss
  saveJobs(newAcc.id, []);

  res.status(201).json({
    ok: true,
    settings: {
      id: newAcc.id,
      setupComplete: true,
      businessName: newAcc.businessName,
      phone: newAcc.phone,
      email: newAcc.email,
      workers: []
    }
  });
});

// Sign in to an existing business using email + password
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  const cleanEmail = (email || '').trim().toLowerCase();
  const accounts = loadAccounts();
  const acc = accounts.find(a => a.email === cleanEmail && a.password === password);
  if (!acc) {
    return res.status(401).json({ error: 'Incorrect email or password.' });
  }
  res.json({
    ok: true,
    settings: {
      id: acc.id,
      setupComplete: true,
      businessName: acc.businessName,
      phone: acc.phone,
      email: acc.email,
      workers: acc.workers || []
    }
  });
});

// --- WORKERS (per business) ---
app.post('/api/workers', (req, res) => {
  const bizId = getBizId(req);
  const name = (req.body.name || '').trim();
  if (!bizId || !name) return res.status(400).json({ error: 'Worker name is required.' });

  const accounts = loadAccounts();
  const acc = accounts.find(a => a.id === bizId);
  if (!acc) return res.status(404).json({ error: 'Business not found.' });

  if (!acc.workers) acc.workers = [];
  if (!acc.workers.includes(name)) {
    acc.workers.push(name);
    saveAccounts(accounts);
  }
  res.json({ workers: acc.workers });
});

app.delete('/api/workers/:name', (req, res) => {
  const bizId = getBizId(req);
  const name = decodeURIComponent(req.params.name);
  const accounts = loadAccounts();
  const acc = accounts.find(a => a.id === bizId);
  if (!acc) return res.status(404).json({ error: 'Business not found.' });

  acc.workers = (acc.workers || []).filter(w => w !== name);
  saveAccounts(accounts);
  res.json({ workers: acc.workers });
});

// --- JOBS (strictly isolated per business) ---
app.get('/api/jobs', (req, res) => {
  const bizId = getBizId(req);
  if (!bizId) return res.json([]);
  res.json(loadJobs(bizId));
});

app.post('/api/jobs', (req, res) => {
  const bizId = getBizId(req);
  if (!bizId) return res.status(400).json({ error: 'Missing business ID.' });
  const jobs = loadJobs(bizId);
  const nextId = jobs.length > 0 ? Math.max(...jobs.map(j => j.id)) + 1 : 1041;
  const newJob = {
    id: nextId,
    client: req.body.client || 'Unnamed Client',
    phone: req.body.phone || '',
    address: req.body.address || '',
    service: req.body.service || 'Service Call',
    price: Number(req.body.price) || 0,
    tech: req.body.tech || 'All',
    time: req.body.time || 'Today',
    status: 'Scheduled',
    photo: null,
    note: '',
    completedAt: null
  };
  jobs.push(newJob);
  saveJobs(bizId, jobs);
  res.status(201).json(newJob);
});

app.post('/api/jobs/:id/start', (req, res) => {
  const bizId = getBizId(req);
  const jobs = loadJobs(bizId);
  const job = jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  job.status = 'In Progress';
  saveJobs(bizId, jobs);
  res.json(job);
});

app.post('/api/jobs/:id/complete', async (req, res) => {
  const bizId = getBizId(req);
  const jobs = loadJobs(bizId);
  const job = jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  const now = new Date();
  job.status = 'Done';
  job.photo = req.body.photo || job.photo;
  job.note = req.body.note || 'Work completed cleanly and verified on-site.';
  job.completedAt = 'Today, ' + now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  saveJobs(bizId, jobs);

  // Send a real SMS invoice link to the customer when a job is completed
  const baseUrl = `${req.protocol}://${req.get('host')}`;
  const payLink = `${baseUrl}/pay/${job.id}?biz=${encodeURIComponent(bizId)}`;
  await sendRealSms(
    job.phone,
    `Hi ${job.client}, your ${job.service} ($${Number(job.price).toFixed(2)}) is complete! View proof & pay here: ${payLink}`
  );

  res.json(job);
});

app.post('/api/jobs/:id/pay', (req, res) => {
  const bizId = getBizId(req);
  const jobs = loadJobs(bizId);
  const job = jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  job.status = 'Paid';
  saveJobs(bizId, jobs);
  res.json(job);
});

app.post('/api/reset', (req, res) => {
  const bizId = getBizId(req);
  if (bizId) saveJobs(bizId, []);
  res.json([]);
});

// Serve manifest.json if present
app.get('/manifest.json', (req, res) => {
  res.sendFile(path.join(__dirname, 'manifest.json'));
});

// Serve the web app for all main routes
app.get(['/', '/owner', '/worker/:name', '/pay/:id'], (req, res) => {
  res.sendFile(path.join(__dirname, 'crewflow.html'));
});

function getLocalIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return 'localhost';
}

app.listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIp();
  console.log(`\n🚀 CrewFlow server is running!`);
  console.log(`\n   ON THIS COMPUTER:`);
  console.log(`   Owner View:    http://localhost:${PORT}/owner`);
  console.log(`   Worker View:   http://localhost:${PORT}/worker/Mike`);
  console.log(`   Customer View: http://localhost:${PORT}/pay/1041`);
  console.log(`\n   ON YOUR PHONE / OTHER DEVICE (same Wi-Fi):`);
  console.log(`   Owner View:    http://${ip}:${PORT}/owner`);
  console.log(`   Worker View:   http://${ip}:${PORT}/worker/Mike`);
  console.log(`   Customer View: http://${ip}:${PORT}/pay/1041\n`);
});
