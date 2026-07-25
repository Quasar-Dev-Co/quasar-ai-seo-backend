fetch('https://www.quasaraiseo.com/', {
  signal: AbortSignal.timeout(30000)
}).then(r => {
  console.log('Status:', r.status);
  return r.text();
}).then(t => {
  console.log('Length:', t.length);
  console.log('First 300 chars:', t.slice(0, 300));
  process.exit(0);
}).catch(e => {
  console.log('FETCH FAIL:', e.message, e.cause);
  process.exit(1);
});
