import { email } from './skill.js';

// Call the recent function and see what happens
email.handle('recent', { count: 1 }).then(r => {
  console.log('Length:', r.content.length);
  console.log('First 200 chars:', r.content.substring(0, 200));
}).catch(e => console.error('Error:', e));
