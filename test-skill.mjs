import('./skill.js').then(async (m) => {
  const r = await m.email.handle('recent', { count: 1 });
  console.log('RESULT:');
  console.log(r.content);
}).catch(e => console.error('Error:', e.message));
