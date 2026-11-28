import nodemailer from 'nodemailer';
import { BRAND_NAME } from './config.js';

const FROM_NAME = process.env.SUPPORT_EMAIL_FROM_NAME || (BRAND_NAME ? `${BRAND_NAME} Support` : 'Customer Support');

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
    from: `"${FROM_NAME}" <${process.env.SMTP_FROM || process.env.SMTP_USER}>`,
    to: params.to,
    subject: params.subject,
    html: params.bodyHtml,
  });

  console.log('[Email] Sent');
}
