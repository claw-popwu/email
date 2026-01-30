import nodemailer from "nodemailer";

const POP3Client = (await import("poplib")).default;
const parser = (await import("emailjs-mime-parser")).default;

// 从环境变量读取配置，如果没有则使用默认值
const config = {
  smtpServer: process.env.EMAIL_SMTP_SERVER || "smtp.163.com",
  smtpPort: parseInt(process.env.EMAIL_SMTP_PORT || "465"),
  popServer: process.env.EMAIL_POP_SERVER || "pop.163.com",
  popPort: parseInt(process.env.EMAIL_POP_PORT || "995"),
  email: process.env.EMAIL_USER || "claw_popwu@163.com",
  password: process.env.EMAIL_PASSWORD || "VGK2EzGe2vPTkwbF"
};

export const email = {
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
      description: "Get recent emails",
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
          return await this.checkInbox();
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
      return { content: "❌ Missing to, subject, or body", success: false };
    }

    try {
      const transporter = nodemailer.createTransport({
        host: config.smtpServer,
        port: config.smtpPort,
        secure: true,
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

  checkInbox() {
    return new Promise((resolve) => {
      const client = new POP3Client(config.popPort, config.popServer, {
        tlserrs: true
      });
      
      const onErr = (err) => {
        client.quit();
        resolve({ content: `❌ Error: ${err}`, success: false });
      };

      client.on("error", onErr);
      client.on("connect", () => {
        client.login(config.email, config.password);
      });

      client.on("login", () => {
        client.stat((err, data) => {
          client.quit();
          if (err) {
            resolve({ content: `❌ Error: ${err}`, success: false });
          } else {
            const [count, size] = data.split(" ");
            resolve({
              content: `📬 Inbox: ${count} email(s)\n📊 Size: ${(size / 1024).toFixed(1)} KB`,
              success: true
            });
          }
        });
      });
    });
  },

  getRecentEmails(count) {
    return new Promise((resolve) => {
      const client = new POP3Client(config.popPort, config.popServer, {
        tlserrs: true
      });
      const emails = [];
      let processed = 0;

      client.on("error", (err) => {
        resolve({ content: `❌ ${err}`, success: false });
      });

      client.on("connect", () => {
        client.login(config.email, config.password);
      });

      client.on("login", () => {
        client.stat((err, data) => {
          if (err) {
            client.quit();
            resolve({ content: `❌ ${err}`, success: false });
            return;
          }

          const total = parseInt(data.split(" ")[0]);
          const start = Math.max(1, total - count + 1);

          for (let i = total; i >= start; i--) {
            client.retr(i, (err, lines) => {
              processed++;
              if (!err) {
                try {
                  const msg = parser(lines.join("\r\n"));
                  const subject = msg.subject || "(No subject)";
                  const from = msg.from?.text || "(Unknown)";
                  const date = msg.date ? new Date(msg.date).toLocaleString() : "";
                  emails.push(`📧 [${i}] ${subject}\n   From: ${from}\n   Date: ${date}`);
                } catch (e) {
                  emails.push(`📧 [${i}] (解析失败)`);
                }
              }

              if (processed === count) {
                client.quit();
                resolve({
                  content: `📬 Recent ${emails.length} email(s):\n\n${emails.join("\n\n")}`,
                  success: true
                });
              }
            });
          }
        });
      });
    });
  }
};
