// Adds 60 sample artworks (open for 7 days). Start the server first, then: node seed.js
const fs = require('fs'), dir = __dirname + '/sample-art/';
const api = async (path, body, token = '') => (await fetch('http://localhost:3000/api/' + path, { method: body ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', Authorization: token }, body: body && JSON.stringify(body) })).json();
(async () => {
  if (process.env.SEED_SAMPLE_ART !== 'true') {
    console.log('Sample illustration seeding is disabled. Run node fetch-more.js to load museum artworks.');
    return;
  }
  const have = new Set((await api('items')).filter(i => i.status === 'open').map(i => i.title));
  const credentials = { name: 'gallery' + Date.now(), password: 'demo-gallery' };
  await api('register', credentials);
  const { token } = await api('login', credentials);
  for (const { file, ...art } of JSON.parse(fs.readFileSync(dir + 'catalog.json'))) {
    if (have.has(art.title)) continue;
    const image = 'data:image/png;base64,' + fs.readFileSync(dir + file, 'base64');
    await api('items', { ...art, image, minutes: 10080 }, token);
  }
  console.log('Gallery ready');
})();
