import POP3Client from 'poplib';
import * as parserLib from 'emailjs-mime-parser';

const parse = parserLib.default.default;

const client = new POP3Client(995, 'pop.163.com', { enabletls: true });

client.on('connect', () => client.login('claw_popwu@163.com', 'VGK2EzGe2vPTkwbF'));

client.on('login', () => client.retr(8));

client.on('retr', (resp, msgnumber, content, raw) => {
  if (resp) {
    const msg = parse(content);
    
    if (msg.childNodes && msg.childNodes[0]) {
      const child = msg.childNodes[0];
      console.log('contentType:', child.contentType);
      console.log('contentType value:', child.contentType?.value);
      console.log('contentType startsWith text/html:', child.contentType?.value?.startsWith('text/html'));
      console.log('content:', typeof child.content, child.content?.constructor?.name);
    }
    
    client.quit();
  }
});

client.on('error', (e) => console.error('Error:', e.message));
