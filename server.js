/**
 * CrewFlow — Real Backend Server (Node.js + Express)
 * -------------------------------------------------
 * To run this on your computer:
 *   1. Put `server.js` and `crewflow.html` in the same folder.
 *   2. Open your terminal (cmd) in that folder and run:
 *        npm init -y
 *        npm install express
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

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'jobs.json');
const SETTINGS_FILE = path.join(__dirname, 'settings.json');

// Allow large JSON bodies so phone proof photos (base64) can be saved cleanly
app.use(express.json({ limit: '15mb' }));
app.use(express.static(__dirname));

// Clean, empty starter state (no fake jobs)
const DEFAULT_SETTINGS = {
  setupComplete: false,
  businessName: 'CrewFlow',
  phone: '',
  email: '',
  ownerPassword: '',
  workers: []
};

// Helper: Load business settings & workers
function loadSettings() {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) {
      fs.writeFileSync(SETTINGS_FILE, JSON.stringify(DEFAULT_SETTINGS, null, 2));
      return { ...DEFAULT_SETTINGS };
    }
    return JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
  } catch (err) {
    console.error('Error reading settings.json:', err);
    return { ...DEFAULT_SETTINGS };
  }
}

// Helper: Save business settings & workers
function saveSettings(settings) {
  try {
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
  } catch (err) {
    console.error('Error writing settings.json:', err);
  }
}

// Helper: Read jobs from disk (starts empty, no fake jobs)
function loadJobs() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 2));
      return [];
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading jobs.json:', err);
    return [];
  }
}

// Helper: Save jobs to disk
function saveJobs(jobs) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(jobs, null, 2));
  } catch (err) {
    console.error('Error writing jobs.json:', err);
  }
}

// --- SETTINGS & OWNER AUTH ENDPOINTS ---
app.get('/api/settings', (req, res) => {
  const s = loadSettings();
  // Never send the raw password back to the browser
  res.json({
    setupComplete: s.setupComplete,
    businessName: s.businessName,
    phone: s.phone,
    email: s.email,
    workers: s.workers || []
  });
});

app.post('/api/setup', (req, res) => {
  const { businessName, phone, email, password } = req.body;
  if (!businessName || !password) {
    return res.status(400).json({ error: 'Business name and password are required.' });
  }
  const s = loadSettings();
  s.setupComplete = true;
  s.businessName = businessName.trim();
  s.phone = (phone || '').trim();
  s.email = (email || '').trim();
  s.ownerPassword = password;
  saveSettings(s);
  res.json({
    ok: true,
    settings: {
      setupComplete: s.setupComplete,
      businessName: s.businessName,
      phone: s.phone,
      email: s.email,
      workers: s.workers || []
    }
  });
});

app.post('/api/login', (req, res) => {
  const { password } = req.body;
  const s = loadSettings();
  if (!s.setupComplete) {
    return res.status(400).json({ error: 'Owner account not set up yet.' });
  }
  if (password !== s.ownerPassword) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  res.json({ ok: true });
});

app.post('/api/workers', (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Worker name is required.' });
  const s = loadSettings();
  if (!s.workers) s.workers = [];
  if (!s.workers.includes(name)) {
    s.workers.push(name);
    saveSettings(s);
  }
  res.json({ workers: s.workers });
});

app.delete('/api/workers/:name', (req, res) => {
  const name = decodeURIComponent(req.params.name);
  const s = loadSettings();
  s.workers = (s.workers || []).filter(w => w !== name);
  saveSettings(s);
  res.json({ workers: s.workers });
});

// 1. Get all jobs
app.get('/api/jobs', (req, res) => {
  res.json(loadJobs());
});

// 2. Owner creates a new job
app.post('/api/jobs', (req, res) => {
  const jobs = loadJobs();
  const nextId = jobs.length > 0 ? Math.max(...jobs.map(j => j.id)) + 1 : 1041;
  const newJob = {
    id: nextId,
    client: req.body.client || 'Unnamed Client',
    phone: req.body.phone || '',
    address: req.body.address || '',
    service: req.body.service || 'Service Call',
    price: Number(req.body.price) || 0,
    tech: req.body.tech || 'Mike',
    time: req.body.time || 'TBD',
    status: 'Scheduled',
    photo: null,
    note: '',
    completedAt: null
  };
  jobs.push(newJob);
  saveJobs(jobs);
  res.status(201).json(newJob);
});

// 3. Worker starts a job
app.post('/api/jobs/:id/start', (req, res) => {
  const jobs = loadJobs();
  const job = jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  job.status = 'In Progress';
  saveJobs(jobs);
  res.json(job);
});

// 4. Worker marks job complete with proof photo
app.post('/api/jobs/:id/complete', (req, res) => {
  const jobs = loadJobs();
  const job = jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  const now = new Date();
  job.status = 'Done';
  job.photo = req.body.photo || job.photo;
  job.note = req.body.note || 'Work completed cleanly and verified on-site.';
  job.completedAt = 'Today, ' + now.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  saveJobs(jobs);
  res.json(job);
});

// 5. Customer pays the invoice
app.post('/api/jobs/:id/pay', (req, res) => {
  const jobs = loadJobs();
  const job = jobs.find(j => j.id === Number(req.params.id));
  if (!job) return res.status(404).json({ error: 'Job not found' });

  job.status = 'Paid';
  saveJobs(jobs);
  res.json(job);
});

// 6. Reset all jobs to a clean empty schedule
app.post('/api/reset', (req, res) => {
  saveJobs([]);
  res.json([]);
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
