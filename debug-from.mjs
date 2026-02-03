import POP3Client from 'poplib';
import * as parserLib from 'emailjs-mime-parser';

const parse = parserLib.default.default;

function getHeader(headers, name) {
  const key = name.toLowerCase();
  if (headers[key]) {
    const val = headers[key];
    console.log('getHeader for', name, ':', JSON.stringify(val, null, 2));
    if (Array.isArray(val)) {
      if (val[0]) {
        console.log('val[0]:', val[0], 'type:', typeof val[0]);
        if (val[0].address && val[0].name) {
          return `${val[0].name} <${val[0].address}>`;
        } else if (val[0].address) {
          return val[0].address;
        } else if (val[0].value) {
          return val[0].value;
        }
        return JSON.stringify(val[0]);
      }
      return JSON.stringify(val);
    }
    if (typeof val === 'object' && val.value) return val.value;
    return String(val);
  }
  return "";
}

const client = new POP3Client(995, 'pop.163.com', { enabletls: true });

client.on('connect', () => client.login('claw_popwu@163.com', 'VGK2EzGe2vPTkwbF'));

client.on('login', () => client.retr(8));

client.on('retr', (resp, msgnumber, content, raw) => {
  if (resp) {
    const msg = parse(content);
    const from = getHeader(msg.headers, 'from');
    console.log('Final from:', from);
    client.quit();
  }
});

client.on('error', (e) => console.error('Error:', e.message));
