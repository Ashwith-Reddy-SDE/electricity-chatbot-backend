import nodemailer from 'nodemailer';

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: parseInt(process.env.SMTP_PORT || '587'),
  secure: false, // STARTTLS
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
});

export async function sendEmail(params: {
  to: string;
  subject: string;
  bodyHtml: string;
}): Promise<void> {
  await transporter.sendMail({
    from: `"Example Energy Support" <${process.env.SMTP_USER}>`,
    to: params.to,
    subject: params.subject,
    html: params.bodyHtml,
  });

  console.log(`[Email] Sent to ${params.to} — "${params.subject}"`);
}
