fetch('http://localhost:3003/v1/models', {
  headers: { Authorization: 'Bearer 5c88cecda5ffbc92644065823d3df4ab' }
}).then(r => r.text()).then(t => {
  console.log('NODE FETCH OK:', t.slice(0, 200));
  process.exit(0);
}).catch(e => {
  console.log('NODE FETCH FAIL:', e.message);
  process.exit(1);
});
