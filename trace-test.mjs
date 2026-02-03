import POP3Client from 'poplib';
import * as parserLib from 'emailjs-mime-parser';

const parse = parserLib.default.default;

function decodeContent(content, encoding) {
  console.log('decodeContent called with encoding:', encoding, 'type:', typeof encoding);
  if (!content) return "";
  
  let enc = encoding;
  if (typeof encoding === 'object' && encoding !== null && encoding.value) {
    enc = encoding.value;
    console.log('Encoding extracted from object:', enc);
  }
  
  if (content instanceof Uint8Array) {
    const buffer = Buffer.from(content);
    
    if (enc === 'base64') {
      return buffer.toString('utf-8');
    } else if (enc === 'quoted-printable') {
      let text = buffer.toString('utf-8');
      text = text.replace(/=\r?\n/g, '');
      console.log('After qp decode length:', text.length);
      return text;
    }
    return buffer.toString('utf-8');
  }
  
  return String(content);
}

function extractText(node, depth = 0) {
  let text = [];
  
  if (!node) return text;
  
  const contentType = node.contentType?.value || '';
  const cte = node.contentTransferEncoding || '';
  console.log('extractText depth', depth, 'contentType:', contentType, 'has content:', node.content !== undefined);
  
  if (node.content !== undefined && node.content !== null) {
    if (contentType.startsWith('text/plain')) {
      const decoded = decodeContent(node.content, cte);
      if (decoded.trim().length > 0) {
        text.push(decoded.trim());
      }
    } else if (contentType.startsWith('text/html')) {
      console.log('Processing HTML content...');
      let html = decodeContent(node.content, cte);
      console.log('HTML after decode length:', html.length);
      
      html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<<<STYLE>>>');
      console.log('After style removal:', html.length);
      
      html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
      html = html.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');
      html = html.replace(/<!--[\s\S]*?-->/g, '');
      html = html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '');
      html = html.replace(/<(meta|link|title)\b[^>]*>/gi, '');
      
      html = html.replace(/<br\s*\/?>/gi, '\n');
      html = html.replace(/<\/p>/gi, '\n\n');
      html = html.replace(/<\/div>/gi, '\n');
      html = html.replace(/<\/h[1-6]>/gi, '\n\n');
      html = html.replace(/<\/li>/gi, '\n');
      html = html.replace(/<\/tr>/gi, '\n');
      html = html.replace(/<\/td>/gi, ' ');
      html = html.replace(/<\/th>/gi, ' ');
      
      html = html.replace(/<[^>]+>/g, '');
      
      html = html.replace(/&nbsp;/g, ' ');
      html = html.replace(/&lt;/g, '<');
      html = html.replace(/&gt;/g, '>');
      html = html.replace(/&amp;/g, '&');
      html = html.replace(/&quot;/g, '"');
      html = html.replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)));
      html = html.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      
      html = html.replace(/[ \t]+/g, ' ');
      html = html.replace(/\n{3,}/g, '\n\n');
      
      const cleanText = html.trim();
      console.log('Final clean text length:', cleanText.length);
      
      if (cleanText.length > 20) {
        text.push(cleanText);
      }
    }
  }
  
  if (node.childNodes && node.childNodes.length > 0) {
    for (const child of node.childNodes) {
      text = text.concat(extractText(child, depth + 1));
    }
  }
  
  return text;
}

const client = new POP3Client(995, 'pop.163.com', { enabletls: true });

client.on('connect', () => client.login('claw_popwu@163.com', 'VGK2EzGe2vPTkwbF'));

client.on('login', () => client.retr(8));

client.on('retr', (resp, msgnumber, content, raw) => {
  if (resp) {
    const msg = parse(content);
    const texts = extractText(msg);
    console.log('Texts found:', texts.length);
    if (texts.length > 0) {
      console.log('First text preview:', texts[0].substring(0, 200));
    }
    client.quit();
  }
});

client.on('error', (e) => console.error('Error:', e.message));
