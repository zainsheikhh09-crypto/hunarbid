
// Downloads public-domain artworks from The Met (needs internet).
// Start the server first: node fetch-art.js

const fs = require('fs');

const MET = 'https://collectionapi.metmuseum.org/public/collection/v1/';

const groups = [
  ['Painting', 11, 'landscape'],
  ['Calligraphy', 14, 'calligraphy'],
  ['Textile art', 14, 'textile'],
  ['Pottery', 14, 'bowl'],
  ['Photography', 19, 'landscape'],
  ['Prints', 6, 'woodblock print']
];

const json = async url => {
  const r = await fetch(url);
  if (!r.ok) throw Error('HTTP ' + r.status);
  return r.json();
};

const api = async (path, body, token = '') => (
  await fetch('http://localhost:3000/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: token
    },
    body: body && JSON.stringify(body)
  })
).json();

(async () => {

  fs.mkdirSync(__dirname + '/public/art', { recursive: true });

  const have = new Set((await api('items')).map(i => i.image));

  const credentials = {
    name: 'museum' + Date.now(),
    password: 'demo-gallery'
  };

  await api('register', credentials);

  const { token } = await api('login', credentials);

  for (const [category, dept, q] of groups) {

    let count = 0;

    const { objectIDs } = await json(
      `https://collectionapi.metmuseum.org/public/collection/v1.1/search?departmentId=${dept}&hasImages=true&limit=300&q=${encodeURIComponent(q)}`
    );

    console.log(category, 'candidates:', (objectIDs || []).length);

    for (const id of (objectIDs || []).slice(0, 300)) {

      if (count === 50) break;

      try {
        const o = await json(MET + 'objects/' + id);

        if (!o.isPublicDomain || !o.primaryImageSmall) continue;

        const image = `/art/${id}.jpg`;

        if (!have.has(image)) {

          const r = await fetch(o.primaryImageSmall);

          if (!r.ok) continue;

          fs.writeFileSync(
            __dirname + '/public' + image,
            Buffer.from(await r.arrayBuffer())
          );

          const saved = await api('items', {
            title: o.title.slice(0, 60),
            artist: o.artistDisplayName || 'Unknown artist',
            category,
            image,
            description: `${[o.medium, o.objectDate].filter(Boolean).join(', ')}. Demo image from The Met Open Access (public domain).`,
            price: 3000 + (id % 20) * 500,
            minutes: 10080
          }, token);

          if (saved.error) throw Error(saved.error);

          have.add(image);
        }

        count++;

        console.log(category, count, o.title);

      } catch (e) {
        console.log('skipped', id, e.message);
      }

      await new Promise(r => setTimeout(r, 150));
    }

    console.log(category, 'finished. Total artworks:', count);
  }

  console.log('Finished downloading artworks!');

})().catch(e => console.log('Could not load artworks:', e.message));
