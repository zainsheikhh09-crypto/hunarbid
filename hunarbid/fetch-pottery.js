// Adds pottery photos from the Cleveland Museum of Art (CC0). Start the server first: node fetch-pottery.js
const fs = require('fs');
const CMA = 'https://openaccess-api.clevelandart.org/api/artworks/';
const queries = ['vase', 'bowl', 'jar', 'ewer', 'ceramic', 'tile', 'jug', 'cup'];
const kind = /vase|bowl|jar|jug|ewer|cup|dish|plate|tile|vessel|ceramic|pottery|flask|bottle|porcelain|earthenware|stoneware/i;
const json = async url => { const r = await fetch(url); if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); };
const api = async (path, body, token = '') => (await fetch('http://localhost:3000/api/' + path, { method: body ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', Authorization: token }, body: body && JSON.stringify(body) })).json();
(async () => {
  fs.mkdirSync(__dirname + '/public/art', { recursive: true });
  const have = new Set((await api('items')).map(i => i.image));
  const credentials = { name: 'museum' + Date.now(), password: 'demo-gallery' };
  await api('register', credentials);
  const { token } = await api('login', credentials);
  const seen = new Set();
  let count = 0;
  for (const q of queries) {
    if (count >= 12) break;
    const { data } = await json(`${CMA}?q=${q}&cc0=1&has_image=1&limit=40&fields=id,title,type,technique,creation_date,creators,images`);
    console.log(q, 'candidates:', data.length);
    for (const a of data) {
      if (count >= 12) break;
      const url = a.images && a.images.web && a.images.web.url;
      if (!url || seen.has(a.id) || !kind.test([a.title, a.type, a.technique].join(' '))) continue;
      seen.add(a.id);
      try {
        const image = `/art/${10000000 + a.id}.jpg`;   // the offset keeps these names separate from Met ids
        if (!have.has(image)) {
          const r = await fetch(url);
          if (!r.ok) continue;
          fs.writeFileSync(__dirname + '/public' + image, Buffer.from(await r.arrayBuffer()));
          const artist = ((a.creators && a.creators[0] && a.creators[0].description) || 'Unknown artist').split(' (')[0];
          const saved = await api('items', { title: a.title.slice(0, 60), artist, category: 'Pottery', image,
            description: `${[a.technique, a.creation_date].filter(Boolean).join(', ')}. Demo image from the Cleveland Museum of Art Open Access (CC0).`,
            price: 3000 + (a.id % 20) * 500, minutes: 10080 }, token);
          if (saved.error) throw Error(saved.error);
        }
        count++;
        console.log('Pottery', count, a.title);
      } catch (e) { console.log('skipped', a.id, e.message); }
      await new Promise(r => setTimeout(r, 150));
    }
  }
  console.log('Finished');
})().catch(e => console.log('Could not load pottery:', e.message));