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

// Allow large JSON bodies so phone proof photos (base64) can be saved cleanly
app.use(express.json({ limit: '15mb' }));
app.use(express.static(__dirname));

// Default starter jobs if jobs.json doesn't exist yet
const DEFAULT_JOBS = [
  {
    id: 1041,
    client: "Elena Rostova",
    phone: "(555) 218-4490",
    address: "214 Oakwood Ave, Apt 2B",
    service: "Standard House Cleaning (3BR)",
    price: 185,
    tech: "Sarah",
    time: "9:00 AM",
    status: "Done",
    photo: "https://placehold.co/600x360/065f46/a7f3d0?text=Clean+Kitchen+%26+Living+Room+%E2%9C%93",
    note: "Kitchen, bathrooms, and floors deep cleaned and sanitized.",
    completedAt: "Today, 10:42 AM"
  },
  {
    id: 1042,
    client: "Marcus Vance",
    phone: "(555) 893-1120",
    address: "789 Pine St",
    service: "Under-Sink Pipe Leak Repair",
    price: 220,
    tech: "Mike",
    time: "11:00 AM",
    status: "In Progress",
    photo: null,
    note: "",
    completedAt: null
  },
  {
    id: 1043,
    client: "Priya Patel",
    phone: "(555) 402-7765",
    address: "1050 Cedar Blvd, Suite 4",
    service: "Faucet Replacement & Seal Check",
    price: 165,
    tech: "Alex",
    time: "1:30 PM",
    status: "Scheduled",
    photo: null,
    note: "",
    completedAt: null
  }
];

// Helper: Read jobs from disk
function loadJobs() {
  try {
    if (!fs.existsSync(DATA_FILE)) {
      fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_JOBS, null, 2));
      return DEFAULT_JOBS;
    }
    const raw = fs.readFileSync(DATA_FILE, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('Error reading jobs.json:', err);
    return DEFAULT_JOBS;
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

// 6. Reset demo data
app.post('/api/reset', (req, res) => {
  saveJobs(DEFAULT_JOBS);
  res.json(DEFAULT_JOBS);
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