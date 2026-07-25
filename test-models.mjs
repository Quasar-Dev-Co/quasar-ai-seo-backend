fetch('http://localhost:3003/v1/models', {
  headers: { Authorization: 'Bearer 5c88cecda5ffbc92644065823d3df4ab' }
}).then(r => r.json()).then(d => {
  d.data.forEach(m => console.log(m.id));
  process.exit(0);
}).catch(e => {
  console.log('FAIL:', e.message);
  process.exit(1);
});
