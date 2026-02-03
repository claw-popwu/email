import('./skill.js').then(async (m) => {
  try {
    const r = await m.email.handle('recent', { count: 8 });
    console.log(r.content);
    process.exit(0);
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
});
