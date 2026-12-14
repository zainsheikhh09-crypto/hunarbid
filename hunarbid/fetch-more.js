$env:SITE="https://hunarbid-oa95n172l-zainnn1.vercel.app"// Adds public-domain artworks from three museum APIs (Cleveland, Art Institute of Chicago, The Met).
// Start the server first, then:
//   node fetch-more.js                      -> 10 images for every category
//   node fetch-more.js 15                   -> 15 images per category
//   node fetch-more.js 12 Painting Nature   -> only these categories
// Safe to re-run: images already in the gallery are skipped.
const fs = require('fs');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const enc = encodeURIComponent;
const HEADERS = { 'User-Agent': 'HunarBid-demo (student project)', 'AIC-User-Agent': 'HunarBid-demo (student project)' };
const json = async url => { const r = await fetch(url, { headers: HEADERS }); if (!r.ok) throw Error('HTTP ' + r.status); return r.json(); };
const api = async (path, body, token = '') => (await fetch((process.env.SITE || 'http://localhost:3000') + '/api/' + path, { method: body ? 'POST' : 'GET',
  headers: { 'Content-Type': 'application/json', Authorization: token }, body: body && JSON.stringify(body) })).json();

const [, , first, ...only] = process.argv;
const PER = +first || 10;

// Each category: search words, a filter on the artwork's type/title, and a Met department id.
const groups = [
  { category: 'Painting', words: ['landscape', 'village', 'mountains', 'river'], re: /painting|oil|watercolor|acrylic|tempera/i, dept: 11 },
  { category: 'Calligraphy', words: ['calligraphy', 'manuscript', 'folio'], re: /calligraph|manuscript|folio|page|qur/i, dept: 14 },
  { category: 'Textile art', words: ['textile', 'carpet', 'embroidery', 'silk', 'tapestry'], re: /textile|carpet|rug|embroider|silk|velvet|tapestry|brocade|shawl|cloth/i, dept: 14 },
  { category: 'Tile work', words: ['tile', 'tiles', 'mosaic'], re: /tile|mosaic/i, dept: 14 },
  { category: 'Pottery', words: ['vase', 'bowl', 'jar', 'ewer', 'ceramic'], re: /vase|bowl|jar|jug|ewer|cup|dish|plate|tile|vessel|ceramic|pottery|flask|bottle|porcelain|earthenware|stoneware/i, dept: 13 },
  { category: 'Photography', words: ['landscape', 'portrait', 'street'], re: /photo|albumen|gelatin|daguerreotype|silver/i, dept: 19 },
  { category: 'Prints', words: ['woodblock', 'etching', 'lithograph'], re: /print|woodcut|woodblock|etching|lithograph|engraving/i, dept: 9 },
  { category: 'Abstract', words: ['abstract', 'geometric', 'composition'], re: null, dept: 21 },
  { category: 'Nature', words: ['flowers', 'birds', 'trees', 'animals'], re: null, dept: 11 },
].filter(g => !only.length || only.includes(g.category));

// Each source returns a list of { id, image, title, artist, url, info[], text, credit }.
// The offset keeps file names (/art/<number>.jpg) from clashing between museums.
const sources = [
  { name: 'Cleveland', offset: 10000000,
    search: async q => (await json(`https://openaccess-api.clevelandart.org/api/artworks/?q=${enc(q)}&cc0=1&has_image=1&limit=60&fields=id,title,type,technique,creation_date,creators,images`)).data
      .filter(a => a.images && a.images.web && a.images.web.url)
      .map(a => ({ id: a.id, title: a.title, url: a.images.web.url, info: [a.technique, a.creation_date],
        artist: ((a.creators && a.creators[0] && a.creators[0].description) || '').split(' (')[0],
        text: [a.title, a.type, a.technique].join(' '), credit: 'Cleveland Museum of Art Open Access (CC0)' })) },
  { name: 'Art Institute of Chicago', offset: 20000000,
    search: async q => (await json(`https://api.artic.edu/api/v1/artworks/search?q=${enc(q)}&query[term][is_public_domain]=true&limit=60&fields=id,title,artist_title,date_display,medium_display,image_id,artwork_type_title,classification_title`)).data
      .filter(a => a.image_id)
      .map(a => ({ id: a.id, title: a.title, artist: a.artist_title, url: `https://www.artic.edu/iiif/2/${a.image_id}/full/843,/0/default.jpg`,
        info: [a.medium_display, a.date_display], text: [a.title, a.artwork_type_title, a.classification_title, a.medium_display].join(' '),
        credit: 'Art Institute of Chicago Open Access (public domain)' })) },
  { name: 'The Met', offset: 0,
    search: async (q, g) => {
      const { objectIDs } = await json(`https://collectionapi.metmuseum.org/public/collection/v1.1/search?departmentId=${g.dept}&hasImages=true&limit=100&q=${enc(q)}`);
      const out = [];
      for (const id of (objectIDs || []).slice(0, 40)) {
        const o = await json('https://collectionapi.metmuseum.org/public/collection/v1/objects/' + id).catch(() => null);
        if (o && o.isPublicDomain && o.primaryImageSmall) out.push({ id, title: o.title, artist: o.artistDisplayName, url: o.primaryImageSmall,
          info: [o.medium, o.objectDate], text: [o.title, o.objectName, o.classification, o.medium].join(' '), credit: 'The Met Open Access (public domain)' });
        await sleep(100);
      }
      return out;
    } },
];

(async () => {
  fs.mkdirSync(__dirname + '/public/art', { recursive: true });
  const have = new Set((await api('items')).map(i => i.image));
  const credentials = { name: 'museum' + Date.now(), password: 'demo-gallery' };
  await api('register', credentials);
  const { token } = await api('login', credentials);
  const seen = new Set();

  // Returns true if the artwork is now in the gallery (added now or already there).
  async function add(category, src, a) {
    const image = `/art/${src.offset + a.id}.jpg`;
    if (seen.has(image)) return false;
    seen.add(image);
    try {
      if (!have.has(image)) {
        const r = await fetch(a.url, { headers: HEADERS });
        if (!r.ok) return false;
        fs.writeFileSync(__dirname + '/public' + image, Buffer.from(await r.arrayBuffer()));
        const saved = await api('items', { title: (a.title || 'Untitled').slice(0, 60), artist: a.artist || 'Unknown artist', category, image,
          description: `${a.info.filter(Boolean).join(', ')}. Demo image from ${a.credit}.`.replace(/^\. /, ''),
          price: 3000 + (a.id % 20) * 500, minutes: 10080 }, token);
        if (saved.error) throw Error(saved.error);
        have.add(image);
        await sleep(150);
      }
      return true;
    } catch (e) { console.log('skipped', src.name, a.id, e.message); return false; }
  }

  for (const g of groups) {
    let count = 0;
    const used = {};
    // Pass 1: an equal share from each museum for variety. Pass 2: top up from any museum.
    for (const quota of [Math.ceil(PER / sources.length), PER]) {
      for (const src of sources) {
        for (const q of g.words) {
          if (count >= PER || (used[src.name] || 0) >= quota) break;
          let list = [];
          try { list = await src.search(q, g); } catch (e) { console.log(g.category, src.name, q, 'search failed:', e.message); continue; }
          console.log(g.category, '|', src.name, '|', q, '| candidates:', list.length);
          for (const a of list) {
            if (count >= PER || (used[src.name] || 0) >= quota) break;
            if (g.re && !g.re.test(a.text)) continue;
            if (await add(g.category, src, a)) { count++; used[src.name] = (used[src.name] || 0) + 1; console.log(g.category, count, a.title); }
          }
        }
      }
    }
    console.log('==', g.category, 'done:', count, 'of', PER, used);
  }
  console.log('Finished. Commit public/art/ if you deploy.');
})().catch(e => console.log('Could not load artworks:', e.message));