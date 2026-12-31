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
