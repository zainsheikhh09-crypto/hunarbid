// Usage: node stress.js ITEM_ID AMOUNT   (registers 50 bidders who all bid the same amount at once)
const [id, amount] = process.argv.slice(2).map(Number);
const post = (path, body, token = '') => fetch('http://localhost:3000/api/' + path, { method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: token }, body: JSON.stringify(body) });
(async () => {
  const users = await Promise.all([...Array(50)].map(async (_, n) =>
    (await post('register', { name: `bot${Date.now()}_${n}`, password: 'x' })).json()));
  for (const u of users) {
    const { id: pay } = await (await post('payments', { amount }, u.token)).json();
    await post(`payments/${pay}/confirm`, { success: true }, u.token);
  }
  const results = await Promise.all(users.map(u => post(`items/${id}/bid`, { amount }, u.token)));
  console.log('Accepted:', results.filter(r => r.ok).length, '(should be 1)');
})();
