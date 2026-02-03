import POP3Client from 'poplib';
import * as parserLib from 'emailjs-mime-parser';

const parse = parserLib.default.default;

function decodeContent(content, encoding) {
  if (!content) return "";
  
  let enc = encoding;
  if (typeof encoding === 'object' && encoding !== null && encoding.value) {
    enc = encoding.value;
  }
  
  if (content instanceof Uint8Array) {
    const buffer = Buffer.from(content);
    
    if (enc === 'base64') {
      return buffer.toString('utf-8');
    } else if (enc === 'quoted-printable') {
      let text = buffer.toString('utf-8');
      text = text.replace(/=\r?\n/g, '');
      return text;
    }
    return buffer.toString('utf-8');
  }
  
  return String(content);
}

function getHeader(headers, name) {
  const key = name.toLowerCase();
  if (headers[key]) {
    const val = headers[key];
    if (Array.isArray(val)) {
      if (val[0]?.value) return val[0].value;
      return JSON.stringify(val[0]);
    }
    if (typeof val === 'object' && val.value) return val.value;
    return String(val);
  }
  return "";
}

function extractText(node, depth = 0) {
  let text = [];
  
  if (!node) return text;
  
  const contentType = node.contentType?.value || '';
  const cte = node.contentTransferEncoding || '';
  
  if (node.content !== undefined && node.content !== null) {
    if (contentType.startsWith('text/plain')) {
      const decoded = decodeContent(node.content, cte);
      if (decoded.trim().length > 0) {
        text.push(decoded.trim());
      }
    } else if (contentType.startsWith('text/html')) {
      let html = decodeContent(node.content, cte);
      
      console.log('Original HTML length:', html.length);
      
      // 移除 style 和 script 标签
      html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<<<STYLE>>>');
      console.log('After style removal:', html.length, 'styles:', (html.match(/<<<STYLE>>>/g) || []).length);
      
      html = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
      html = html.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '');
      html = html.replace(/<!--[\s\S]*?-->/g, '');
      
      // 移除 head 标签及其内容
      html = html.replace(/<head\b[^>]*>[\s\S]*?<\/head>/gi, '');
      
      // 移除 meta, link, title 标签
      html = html.replace(/<(meta|link|title)\b[^>]*>/gi, '');
      
      // 移除 HTML 标签，保留文本
      html = html.replace(/<br\s*\/?>/gi, '\n');
      html = html.replace(/<\/p>/gi, '\n\n');
      html = html.replace(/<\/div>/gi, '\n');
      html = html.replace(/<\/h[1-6]>/gi, '\n\n');
      html = html.replace(/<\/li>/gi, '\n');
      html = html.replace(/<\/tr>/gi, '\n');
      html = html.replace(/<\/td>/gi, ' ');
      html = html.replace(/<\/th>/gi, ' ');
      
      // 移除剩余标签
      html = html.replace(/<[^>]+>/g, '');
      
      // 解码 HTML 实体
      html = html.replace(/&nbsp;/g, ' ');
      html = html.replace(/&lt;/g, '<');
      html = html.replace(/&gt;/g, '>');
      html = html.replace(/&amp;/g, '&');
      html = html.replace(/&quot;/g, '"');
      html = html.replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)));
      html = html.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      
      // 清理空白和多余换行
      html = html.replace(/[ \t]+/g, ' ');
      html = html.replace(/\n{3,}/g, '\n\n');
      
      const cleanText = html.trim();
      console.log('Clean text length:', cleanText.length);
      console.log('Clean text preview:', cleanText.substring(0, 500));
      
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
    
    console.log('=== Headers ===');
    console.log('Subject:', getHeader(msg.headers, 'subject'));
    console.log('From:', getHeader(msg.headers, 'from'));
    
    console.log('\n=== Extracting Text ===');
    const texts = extractText(msg);
    console.log('\n=== Final Result ===');
    console.log('Texts found:', texts.length);
    if (texts.length > 0) {
      console.log(texts[0].substring(0, 500));
    }
    
    client.quit();
  }
});

client.on('error', (e) => console.error('Error:', e.message));
