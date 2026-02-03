import POP3Client from 'poplib';
import * as parserLib from 'emailjs-mime-parser';
import fs from 'node:fs/promises';
import path from 'node:path';

// Import the same functions from skill.js
const mimeParser = parserLib.default?.default || parserLib.default;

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
      
      html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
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

function parseEmail(rawContent) {
  try {
    const msg = mimeParser(rawContent);
    
    const subject = decodeMimeText(getHeader(msg.headers, 'subject'));
    const from = decodeMimeText(getHeader(msg.headers, 'from'));
    const dateStr = getHeader(msg.headers, 'date');
    const date = dateStr ? new Date(dateStr).toLocaleString() : "";
    const textParts = extractText(msg);
    const bodyText = textParts.join('\n\n').trim();
    
    return { subject, from, date, body: bodyText };
  } catch (e) {
    console.error('Parse error:', e.message);
    return null;
  }
}

function decodeMimeText(encoded) {
  if (!encoded) return "";
  if (!encoded.includes('=?')) return encoded;
  
  const regex = /=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi;
  let result = encoded;
  let match;
  
  while ((match = regex.exec(encoded)) !== null) {
    const charset = match[1].toLowerCase();
    const encoding = match[2].toUpperCase();
    const content = match[3];
    
    let decoded;
    if (encoding === 'B') {
      decoded = Buffer.from(content, 'base64');
    } else {
      let qp = content.replace(/_/g, ' ');
      decoded = Buffer.from(qp, 'quoted-printable');
    }
    
    const text = charset === 'utf-8' || charset === 'utf8' 
      ? decoded.toString('utf-8') 
      : new TextDecoder(charset).decode(decoded);
    
    result = result.replace(match[0], text);
  }
  
  return result;
}

// Test
const client = new POP3Client(995, 'pop.163.com', { enabletls: true });

client.on('connect', () => client.login('claw_popwu@163.com', 'VGK2EzGe2vPTkwbF'));

client.on('login', () => client.retr(8));

client.on('retr', (resp, msgnumber, content, raw) => {
  if (resp) {
    const result = parseEmail(content);
    console.log('Subject:', result?.subject);
    console.log('From:', result?.from);
    console.log('Body preview:', result?.body?.substring(0, 200));
    client.quit();
  }
});

client.on('error', (e) => console.error('Error:', e.message));
