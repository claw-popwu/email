// Clear require cache if any
delete globalThis._moduleCache;

// Import fresh
const { email } = await import('./skill.js?fresh=' + Date.now());
console.log('Testing recent...');
const r = await email.handle('recent', { count: 1 });
console.log('Content preview:', r.content.substring(0, 300));
