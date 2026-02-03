import { popmail } from './skill.js';

const args = process.argv.slice(2);
const cmd = args[0] || 'inbox';

function parseKeyValueArgs(rawArgs) {
  const out = {};
  for (const arg of rawArgs) {
    const idx = arg.indexOf('=');
    if (idx <= 0) continue;
    const key = arg.slice(0, idx).trim();
    const value = arg.slice(idx + 1).trim();
    if (key) out[key] = value;
  }
  return out;
}

function showUsage() {
  console.log('Usage:');
  console.log('  popmail inbox [count]                 # 检查收件箱');
  console.log('  popmail recent [count]                # 获取最近邮件');
  console.log('  popmail send <to> <subject> <body>    # 发送邮件');
  console.log('  popmail send to=... subject=... body=...  # 发送邮件 (key=value)');
}

if (cmd === 'inbox') {
  const count = parseInt(args[1], 10) || 10;
  popmail.handle('inbox', { count }).then(r => console.log(r.content));
} else if (cmd === 'recent') {
  const count = parseInt(args[1], 10) || 3;
  popmail.handle('recent', { count }).then(r => console.log(r.content));
} else if (cmd === 'send') {
  const kv = parseKeyValueArgs(args.slice(1));
  const to = kv.to || args[1];
  const subject = kv.subject || args[2];
  const body = kv.body || args[3];

  if (!to || !subject || !body) {
    showUsage();
    process.exit(1);
  }

  popmail.handle('send', { to, subject, body }).then(r => console.log(r.content));
} else {
  showUsage();
  process.exit(1);
}
