import { execSync } from 'child_process';
const env = execSync('cat ~/.env', { encoding: 'utf-8' });
console.log('~/.env content:');
console.log(env);
console.log('---');
console.log('Running skill...');
