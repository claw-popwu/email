import nodemailer from "nodemailer";
import fs from "node:fs/promises";
import path from "node:path";
import toml from "toml";

const POP3Client = (await import("poplib")).default;
const parserModule = await import("emailjs-mime-parser");
const mimeParser = parserModule.default?.default || parserModule.default;

// 从 ~/.config/popmail/config.toml 加载配置
const CONFIG_PATH = path.join(process.env.HOME || '', '.config', 'popmail', 'config.toml');

function getSection(data, keys) {
  for (const key of keys) {
    if (data && data[key]) return data[key];
  }
  return {};
}

async function loadConfig() {
  let content;
  try {
    content = await fs.readFile(CONFIG_PATH, 'utf-8');
  } catch (e) {
    throw new Error(`无法读取配置文件: ${CONFIG_PATH}`);
  }

  let data;
  try {
    data = toml.parse(content);
  } catch (e) {
    throw new Error(`配置文件解析失败: ${e.message}`);
  }

  const account = getSection(data, ['account', 'popmail']);
  const pop3 = getSection(data, ['pop3', 'pop']);
  const smtp = getSection(data, ['smtp']);

  const email = account.email;
  const password = account.password;
  const popHost = pop3.host;
  const smtpHost = smtp.host;

  if (!email || !password || !popHost || !smtpHost) {
    throw new Error('配置缺少必要字段: account.email, account.password, pop3.host, smtp.host');
  }

  const popPort = parseInt(pop3.port || 995, 10);
  const smtpPort = parseInt(smtp.port || 465, 10);
  const popSecure = pop3.secure !== undefined ? Boolean(pop3.secure) : true;
  const smtpSecure = smtp.secure !== undefined ? Boolean(smtp.secure) : true;

  return {
    smtpServer: smtpHost,
    smtpPort,
    smtpSecure,
    popServer: popHost,
    popPort,
    popSecure,
    email,
    password
  };
}

const config = await loadConfig();

// 缓存目录
const CACHE_DIR = path.join(process.env.HOME || '/tmp', '.popmail-cache');
const CACHE_INDEX = path.join(CACHE_DIR, 'index.json');

// 确保缓存目录存在
async function ensureCacheDir() {
  try {
    await fs.mkdir(CACHE_DIR, { recursive: true });
  } catch (e) {}
}

// 读取缓存索引
async function getCacheIndex() {
  try {
    await ensureCacheDir();
    const data = await fs.readFile(CACHE_INDEX, 'utf-8');
    return JSON.parse(data);
  } catch {
    return {};
  }
}

// 保存缓存索引
async function saveCacheIndex(index) {
  await fs.writeFile(CACHE_INDEX, JSON.stringify(index, null, 2));
}

// 从缓存读取邮件
async function getCachedEmail(cacheKey) {
  const cachePath = path.join(CACHE_DIR, `${cacheKey}.json`);
  const exists = await fs.access(cachePath).then(() => true).catch(() => false);
  if (!exists) return null;
  const data = await fs.readFile(cachePath, 'utf-8');
  return JSON.parse(data);
}

// 缓存邮件
async function cacheEmail(cacheKey, emailData) {
  const index = await getCacheIndex();
  const cachePath = path.join(CACHE_DIR, `${cacheKey}.json`);
  
  await fs.writeFile(cachePath, JSON.stringify(emailData, null, 2));
  index[cacheKey] = {
    cachedAt: new Date().toISOString(),
    subject: emailData.subject,
    from: emailData.from
  };
  await saveCacheIndex(index);
}

// 解码 MIME 编码字符串
function decodeMimeText(encoded) {
  if (!encoded) return "";
  
  // 如果已经是普通文本，直接返回
  if (!encoded.includes('=?')) return encoded;
  
  try {
    // 处理 =?charset?encoding?content?= 格式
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
        // Quoted-printable 解码
        let qp = content.replace(/_/g, ' ');
        decoded = Buffer.from(qp, 'quoted-printable');
      }
      
      const text = charset === 'utf-8' || charset === 'utf8' 
        ? decoded.toString('utf-8') 
        : new TextDecoder(charset).decode(decoded);
      
      result = result.replace(match[0], text);
    }
    
    return result;
  } catch (e) {
    console.error('Decode error:', e.message);
    return encoded;
  }
}

// 从 headers 对象中获取 header 值
function getHeader(headers, name) {
  const key = name.toLowerCase();
  if (headers[key]) {
    const val = headers[key];
    if (Array.isArray(val)) {
      // 处理数组格式 [{value: [{address, name}], initial: "..."}]
      if (val[0]) {
        // 检查 val[0] 是否包含嵌套的 value 数组（from, to 等字段）
        if (val[0].value && Array.isArray(val[0].value) && val[0].value[0]) {
          const inner = val[0].value[0];
          if (inner.address && inner.name) {
            return `${inner.name} <${inner.address}>`;
          } else if (inner.address) {
            return inner.address;
          }
        }
        // 检查 val[0] 本身是否有 address 和 name
        if (val[0].address && val[0].name) {
          return `${val[0].name} <${val[0].address}>`;
        } else if (val[0].address) {
          return val[0].address;
        } else if (val[0].value) {
          return typeof val[0].value === 'string' ? val[0].value : JSON.stringify(val[0].value);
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

// 解码邮件内容（处理 Uint8Array 和编码）
function decodeContent(content, encoding) {
  if (!content) return "";
  
  // 获取编码值（可能是字符串或对象）
  let enc = encoding;
  if (typeof encoding === 'object' && encoding !== null && encoding.value) {
    enc = encoding.value;
  }
  
  // 如果是 Uint8Array，转换为 Buffer 再解码
  if (content instanceof Uint8Array) {
    const buffer = Buffer.from(content);
    
    if (enc === 'base64') {
      return buffer.toString('utf-8');
    } else if (enc === 'quoted-printable') {
      let text = buffer.toString('utf-8');
      // 移除软换行 (= 后跟换行)
      text = text.replace(/=\r?\n/g, '');
      return text;
    }
    return buffer.toString('utf-8');
  }
  
  return String(content);
}

// 递归提取邮件文本内容
function extractText(node, depth = 0) {
  let text = [];
  
  if (!node) return text;
  
  const contentType = node.contentType?.value || '';
  const cte = node.contentTransferEncoding || '';
  
  // 处理叶子节点
  if (node.content !== undefined && node.content !== null) {
    // 纯文本内容 - 优先使用
    if (contentType.startsWith('text/plain')) {
      const decoded = decodeContent(node.content, cte);
      if (decoded.trim().length > 0) {
        text.push(decoded.trim());
      }
    }
    // HTML 内容 - 需要清理
    else if (contentType.startsWith('text/html')) {
      let html = decodeContent(node.content, cte);
      
      // 移除 style 和 script 标签
      html = html.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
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
      html = html.replace(/&apos;/g, "'");
      html = html.replace(/&#(\d+);/g, (_, num) => String.fromCharCode(parseInt(num, 10)));
      html = html.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
      
      // 清理空白和多余换行
      html = html.replace(/[ \t]+/g, ' ');
      html = html.replace(/\n{3,}/g, '\n\n');
      html = html.replace(/[^\S\r\n]+/g, ' ');
      
      const cleanText = html.trim();
      if (cleanText.length > 20) {  // 忽略太短的文本
        text.push(cleanText);
      }
    }
  }
  
  // 递归处理子节点
  if (node.childNodes && node.childNodes.length > 0) {
    for (const child of node.childNodes) {
      text = text.concat(extractText(child, depth + 1));
    }
  }
  
  return text;
}

// 提取附件信息
function extractAttachments(node, attachments = []) {
  if (!node) return attachments;
  
  // 检查是否是附件
  if (node.disposition?.value === 'attachment' || node.disposition === 'attachment') {
    const filename = node.fileName || decodeMimeText(node['content-disposition']?.parameters?.filename);
    const contentType = node.contentType?.value || 'application/octet-stream';
    const size = node.content?.length || 0;
    
    attachments.push({
      filename: filename || '未命名附件',
      type: contentType,
      size: size
    });
  }
  
  // 递归处理子节点
  if (node.childNodes && node.childNodes.length > 0) {
    for (const child of node.childNodes) {
      extractAttachments(child, attachments);
    }
  }
  
  return attachments;
}

// 解析邮件内容
function parseEmail(rawContent) {
  try {
    const msg = mimeParser(rawContent);
    
    // 提取主题 - headers 对象存储了小写 key
    const subject = decodeMimeText(getHeader(msg.headers, 'subject'));
    
    // 提取发件人
    const from = decodeMimeText(getHeader(msg.headers, 'from'));
    
    // 提取日期
    const dateStr = getHeader(msg.headers, 'date');
    const date = dateStr ? new Date(dateStr).toLocaleString() : "";
    
    // 提取正文
    const textParts = extractText(msg);
    const bodyText = textParts.join('\n\n').trim();
    
    // 提取附件
    const attachments = extractAttachments(msg);
    
    // 提取图片（内嵌图片）
    const images = [];
    if (msg.childNodes) {
      for (const child of msg.childNodes) {
        if (child.contentType?.value?.startsWith('image/') && 
            child.contentDisposition?.value === 'inline') {
          images.push({
            filename: child.fileName || 'image',
            type: child.contentType?.value,
            cid: child.cid?.value
          });
        }
      }
    }
    
    return {
      subject,
      from,
      date,
      body: bodyText,
      attachments,
      images,
      rawLength: rawContent.length
    };
  } catch (e) {
    console.error('Parse error:', e.message, e.stack);
    return null;
  }
}

export const popmail = {
  name: "email",
  description: "Send and receive emails",
  commands: {
    send: {
      name: "send",
      description: "Send an email",
      parameters: {
        to: { type: "string", description: "Recipient email" },
        subject: { type: "string", description: "Email subject" },
        body: { type: "string", description: "Email body" }
      }
    },
    inbox: {
      name: "inbox",
      description: "Check inbox count",
      parameters: {}
    },
    recent: {
      name: "recent",
      description: "Get recent emails with full content",
      parameters: {
        count: { type: "number", description: "Number of emails", optional: true }
      }
    }
  },

  async handle(command, params) {
    try {
      switch (command) {
        case "send":
          return await this.sendEmail(params);
        case "inbox":
          return await this.checkInbox(params?.count);
        case "recent":
          return await this.getRecentEmails(params.count || 5);
        default:
          return { content: `Unknown command: ${command}`, success: false };
      }
    } catch (error) {
      return { content: `Error: ${error.message}`, success: false };
    }
  },

  async sendEmail({ to, subject, body }) {
    if (!to || !subject || !body) {
      throw new Error("缺少必要参数: to, subject, body");
    }

    try {
      const transporter = nodemailer.createTransport({
        host: config.smtpServer,
        port: config.smtpPort,
        secure: config.smtpSecure,
        auth: { user: config.email, pass: config.password }
      });

      const info = await transporter.sendMail({
        from: `Clawdbot <${config.email}>`,
        to,
        subject,
        text: body
      });

      return {
        content: `✅ Email sent!\n📧 ID: ${info.messageId}`,
        success: true
      };
    } catch (error) {
      return { content: `❌ Send failed: ${error.message}`, success: false };
    }
  },

  checkInbox(count = 10) {
    return new Promise((resolve) => {
      const client = new POP3Client(config.popPort, config.popServer, {
        enabletls: config.popSecure
      });
      const emails = [];
      let totalEmails = 0;
      let expected = 0;
      let done = false;
      let pending = null;
      let queue = [];
      let cursor = 0;

      const finish = (payload) => {
        if (done) return;
        done = true;
        try {
          client.quit();
        } catch {}
        resolve(payload);
      };

      const formatHeader = (emailData, msgnumber) => {
        let output = `📧 邮件 #${msgnumber}\n`;
        output += `   主题: ${emailData.subject || "(无主题)"}\n`;
        output += `   发件人: ${emailData.from || "(未知)"}\n`;
        output += `   日期: ${emailData.date || "(无日期)"}`;
        return output;
      };

      const processNext = () => {
        if (done) return;
        if (cursor >= queue.length) {
          finish({
            content: `📬 Inbox: ${totalEmails} email(s)\n` +
              `📄 最近 ${emails.length} 封邮件:\n\n${emails.join("\n\n")}`,
            success: true
          });
          return;
        }
        const msgnumber = queue[cursor];
        pending = { index: cursor, msgnumber };
        client.top(msgnumber, 0);
      };

      const onErr = (err) => {
        finish({ content: `❌ Error: ${err}`, success: false });
      };

      client.on("error", onErr);
      client.on("invalid-state", (cmd) => onErr(`Invalid state for: ${cmd}`));
      client.on("locked", (cmd) => onErr(`POP3 locked for: ${cmd}`));
      client.on("connect", () => {
        client.login(config.email, config.password);
      });

      client.on("login", (success, data) => {
        if (!success) {
          client.quit();
          resolve({ content: `❌ Login failed: ${data}`, success: false });
          return;
        }
        client.stat();
      });

      client.on("stat", (resp, result, raw) => {
        if (!resp) {
          finish({ content: `❌ Error: ${raw}`, success: false });
          return;
        }
        totalEmails = parseInt(result.count);
        expected = Math.min(Math.max(0, count), totalEmails);
        if (expected === 0) {
          finish({ content: "📬 Inbox is empty.", success: true });
          return;
        }
        const start = Math.max(1, totalEmails - expected + 1);
        for (let i = totalEmails; i >= start; i--) {
          queue.push(i);
        }
        processNext();
      });

      client.on("top", (resp, msgnumber, data, raw) => {
        if (!pending || pending.msgnumber !== msgnumber) {
          finish({ content: `❌ Unexpected TOP response for #${msgnumber}`, success: false });
          return;
        }
        if (resp) {
          const emailData = parseEmail(data);
          if (emailData) {
            emails[pending.index] = formatHeader(emailData, msgnumber);
          } else {
            emails[pending.index] = `📧 邮件 #${msgnumber}\n   (解析失败)`;
          }
        } else {
          emails[pending.index] = `📧 邮件 #${msgnumber}\n   (获取失败)`;
        }
        pending = null;
        cursor++;
        processNext();
      });
    });
  },

  getRecentEmails(count) {
    return new Promise(async (resolve) => {
      const client = new POP3Client(config.popPort, config.popServer, {
        enabletls: config.popSecure
      });
      const emails = [];
      let totalEmails = 0;
      let expected = 0;
      let uidlMap = null;
      let done = false;
      let pending = null;
      let queue = [];
      let cursor = 0;

      const finish = (payload) => {
        if (done) return;
        done = true;
        try {
          client.quit();
        } catch {}
        resolve(payload);
      };

      const formatEmail = (emailData, msgnumber) => {
        let output = `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
        output += `📧 邮件 #${msgnumber}\n`;
        output += `━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n`;
        output += `📌 主题: ${emailData.subject}\n`;
        output += `👤 发件人: ${emailData.from}\n`;
        output += `📅 日期: ${emailData.date}\n`;
        
        if (emailData.body) {
          output += `\n📝 正文:\n${emailData.body.substring(0, 500)}${emailData.body.length > 500 ? '...' : ''}\n`;
        }
        
        if (emailData.attachments && emailData.attachments.length > 0) {
          output += `\n📎 附件 (${emailData.attachments.length}):\n`;
          for (const att of emailData.attachments) {
            output += `   • ${att.filename} (${att.type}, ${att.size}B)\n`;
          }
        }
        
        if (emailData.images && emailData.images.length > 0) {
          output += `\n🖼️ 图片 (${emailData.images.length}):\n`;
          for (const img of emailData.images) {
            output += `   • ${img.filename} (${img.cid ? `CID: ${img.cid}` : 'inline'})\n`;
          }
        }
        
        return output;
      };

      const processNext = async () => {
        if (done) return;
        if (cursor >= queue.length) {
          finish({
            content: `📬 最近的 ${emails.length} 封邮件:\n\n${emails.join('\n')}`,
            success: true
          });
          return;
        }

        const item = queue[cursor];
        const cached = await getCachedEmail(item.uid || item.msgnumber.toString());
        if (cached) {
          emails[cursor] = formatEmail(cached, item.msgnumber);
          cursor++;
          setImmediate(processNext);
          return;
        }

        pending = { index: cursor, msgnumber: item.msgnumber, uid: item.uid };
        client.retr(item.msgnumber);
      };

      client.on("error", (err) => {
        finish({ content: `❌ ${err}`, success: false });
      });
      client.on("invalid-state", (cmd) => finish({ content: `❌ Invalid state for: ${cmd}`, success: false }));
      client.on("locked", (cmd) => finish({ content: `❌ POP3 locked for: ${cmd}`, success: false }));

      client.on("connect", () => {
        client.login(config.email, config.password);
      });

      client.on("login", (success, data) => {
        if (!success) {
          client.quit();
          resolve({ content: `❌ Login failed: ${data}`, success: false });
          return;
        }
        client.stat();
      });

      client.on("stat", (resp, result, raw) => {
        if (!resp) {
          finish({ content: `❌ ${raw}`, success: false });
          return;
        }

        totalEmails = parseInt(result.count);
        expected = Math.min(Math.max(0, count), totalEmails);
        if (expected === 0) {
          finish({ content: "📬 Inbox is empty.", success: true });
          return;
        }

        client.uidl();
      });

      client.on("uidl", (resp, msgnumber, data, raw) => {
        if (!resp || !data) {
          finish({ content: `❌ ${raw || "UIDL failed"}`, success: false });
          return;
        }

        uidlMap = data;
        const start = Math.max(1, totalEmails - expected + 1);
        for (let i = totalEmails; i >= start; i--) {
          const uid = uidlMap[i];
          queue.push({ msgnumber: i, uid });
        }
        processNext();
      });

      client.on("retr", async (resp, msgnumber, content, raw) => {
        if (!pending || pending.msgnumber !== msgnumber) {
          finish({ content: `❌ Unexpected RETR response for #${msgnumber}`, success: false });
          return;
        }

        if (resp) {
          let emailData = parseEmail(content);
          if (emailData) {
            await cacheEmail(pending.uid || msgnumber.toString(), emailData);
            emails[pending.index] = formatEmail(emailData, msgnumber);
          } else {
            emails[pending.index] = `📧 [${msgnumber}] (解析失败)`;
          }
        } else {
          emails[pending.index] = `📧 [${msgnumber}] (获取失败)`;
        }

        pending = null;
        cursor++;
        processNext();
      });
    });
  }
};
