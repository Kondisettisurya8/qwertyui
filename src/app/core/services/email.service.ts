import { Injectable } from '@angular/core';
import { SupabaseService } from '../supabase/supabase.service';
import { ToastService } from './toast.service';

export interface EmailResult {
  studentId: string;
  studentName: string;
  email: string;
  success: boolean;
  error?: string;
  sentAt: string;
}

export interface EmailLog {
  id: string;
  to: string;
  studentName: string;
  subject: string;
  body: string;
  sentAt: string;
  status: 'sent' | 'failed';
  type: 'absent_alert' | 'low_attendance' | 'monthly_report' | 'general';
}

@Injectable({
  providedIn: 'root'
})
export class EmailService {
  private emailLogs: EmailLog[] = [];

  constructor(
    private supabase: SupabaseService,
    private toastService: ToastService
  ) {
    this.loadLogs();
  }

  private loadLogs(): void {
    const saved = localStorage.getItem('techwing_email_logs');
    if (saved) {
      try {
        this.emailLogs = JSON.parse(saved);
      } catch (e) {
        this.emailLogs = [];
      }
    }
  }

  private saveLogs(): void {
    try {
      localStorage.setItem('techwing_email_logs', JSON.stringify(this.emailLogs.slice(0, 100)));
    } catch (e) {
      // ignore
    }
  }

  public getLogs(): EmailLog[] {
    return [...this.emailLogs];
  }

  public getRecentSentEmail(toEmail?: string): EmailLog | undefined {
    if (toEmail) {
      return this.emailLogs.find(l => l.to.toLowerCase() === toEmail.toLowerCase());
    }
    return this.emailLogs[0];
  }

  public async getMailServerConfig(): Promise<any> {
    try {
      const res = await fetch('http://localhost:3005/api/config');
      if (res.ok) return await res.json();
    } catch (e) {}
    return null;
  }

  public async saveMailServerConfig(config: any): Promise<boolean> {
    try {
      const res = await fetch('http://localhost:3005/api/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(config)
      });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  /**
   * Send 2FA verification OTP directly to user's registered email
   */
  async sendOTPEmail(email: string, recipientName: string, otpCode: string): Promise<boolean> {
    if (!email || !email.includes('@')) {
      console.warn(`[Email] Invalid registered email for OTP: ${email}`);
      return false;
    }

    const subject = `Welcome to TechWing - Verification Code to Login`;
    const body = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #0f172a; border-radius: 12px; margin-bottom: 20px;">
          <tr>
            <td style="padding: 24px; text-align: center; background-color: #0f172a; border-radius: 12px;">
              <h2 style="margin: 0; padding: 0; font-family: Arial, sans-serif; font-size: 22px; font-weight: 900; letter-spacing: 1px; color: #ffffff !important; line-height: 28px;">
                <font color="#ffffff" style="color: #ffffff !important; text-decoration: none;">
                  TECHWING ATTENDANCE SYSTEM
                </font>
              </h2>
              <p style="margin: 6px 0 0 0; padding: 0; font-family: Arial, sans-serif; font-size: 13px; color: #cbd5e1 !important;">
                <font color="#cbd5e1" style="color: #cbd5e1 !important;">Official Login Verification</font>
              </p>
            </td>
          </tr>
        </table>
        <div style="padding: 8px 8px 24px 8px;">
          <p style="font-size: 16px; color: #1e293b; margin: 0 0 12px 0;">Hello <strong>${recipientName || 'User'}</strong>,</p>
          <p style="color: #334155; line-height: 1.6; font-size: 15px; margin: 0 0 20px 0;">
            <strong>Welcome to TechWing!</strong> Here is your OTP to login to your registered account (<strong>${email}</strong>):
          </p>
          <div style="background-color: #f8fafc; border: 2px dashed #E2661A; padding: 20px; border-radius: 12px; text-align: center; margin: 20px 0;">
            <span style="font-size: 13px; text-transform: uppercase; letter-spacing: 1.5px; font-weight: 700; color: #64748b; display: block; margin-bottom: 8px;">WELCOME TO TECHWING • YOUR LOGIN OTP</span>
            <span style="font-size: 40px; font-weight: 900; letter-spacing: 8px; color: #E2661A; font-family: monospace;">${otpCode}</span>
            <p style="margin: 8px 0 0; font-size: 12px; color: #94a3b8;">This OTP is valid for 10 minutes. Please enter this code to login.</p>
          </div>
          <p style="color: #64748b; font-size: 13px; line-height: 1.5; margin: 0;">
            Please enter this 6-digit OTP code on the verification screen to complete your login. Do not share this code with anyone.
          </p>
        </div>
        <div style="border-top: 1px solid #e2e8f0; padding-top: 16px; font-size: 12px; color: #94a3b8; text-align: center;">
          TechWing Skill Sync Attendance Portal • Automated Login Verification
        </div>
      </div>
    `;

    const success = await this.deliverEmail(email, subject, body, 'general', recipientName);

    // Security: Do NOT store the actual OTP or OTP email body in client-side localStorage
    this.emailLogs.unshift({
      id: `otp-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      to: email,
      studentName: recipientName,
      subject: 'Welcome to TechWing - Verification Code to Login',
      body: '<p>[Secure 2FA OTP Code Dispatched]</p>',
      sentAt: new Date().toISOString(),
      status: success ? 'sent' : 'failed',
      type: 'general'
    });
    this.saveLogs();

    return success;
  }

  /**
   * Send absent email notification to a single student directly.
   */
  async sendAbsentEmail(
    email: string,
    studentName: string,
    rollNumber: string,
    session: string,
    date: string,
    attendancePercentage: number = 75
  ): Promise<boolean> {
    if (!email || !email.includes('@')) {
      console.warn(`[Email] Invalid email for ${studentName}: ${email}`);
      return false;
    }

    const sessionLabel = session === 'morning' ? 'Morning Session (09:15 AM - 11:30 AM)' : 'Afternoon Session (01:15 PM - 03:30 PM)';
    const subject = `⚠️ ABSENT ALERT: Attendance Notice for ${studentName} (${rollNumber}) - ${date}`;
    const body = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 16px; background-color: #ffffff;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #0f172a; border-radius: 12px; margin-bottom: 20px;">
          <tr>
            <td style="padding: 24px; text-align: center; background-color: #0f172a; border-radius: 12px;">
              <h2 style="margin: 0; padding: 0; font-family: Arial, sans-serif; font-size: 22px; font-weight: 900; letter-spacing: 1px; color: #ffffff !important; line-height: 28px;">
                <font color="#ffffff" style="color: #ffffff !important; text-decoration: none;">
                  TECHWING ATTENDANCE SYSTEM
                </font>
              </h2>
              <p style="margin: 6px 0 0 0; padding: 0; font-family: Arial, sans-serif; font-size: 13px; color: #cbd5e1 !important;">
                <font color="#cbd5e1" style="color: #cbd5e1 !important;">Official Absent Notification</font>
              </p>
            </td>
          </tr>
        </table>
        <div style="padding: 20px 0;">
          <p style="font-size: 16px; color: #334155;">Dear <strong>${studentName}</strong> (Roll No: <strong>${rollNumber}</strong>),</p>
          <p style="color: #475569; line-height: 1.6;">
            This email is to notify you that you were marked <span style="color: #ef4444; font-weight: bold;">ABSENT</span> for the <strong>${sessionLabel}</strong> on <strong>${date}</strong>.
          </p>
          <div style="background: #f8fafc; border-left: 4px solid #ef4444; padding: 15px; border-radius: 6px; margin: 20px 0;">
            <p style="margin: 0; font-weight: bold; color: #1e293b;">Session Details:</p>
            <ul style="margin: 8px 0 0; padding-left: 20px; color: #475569;">
              <li>Date: ${date}</li>
              <li>Session: ${session.toUpperCase()}</li>
              <li>Roll Number: ${rollNumber}</li>
              <li>Current Attendance Level: <strong>${attendancePercentage}%</strong></li>
            </ul>
          </div>
          <p style="color: #64748b; font-size: 14px;">
            If you were present and believe this is an error, please submit an attendance correction request through your student portal or contact your class mentor.
          </p>
        </div>
        <div style="border-top: 1px solid #e2e8f0; padding-top: 15px; font-size: 12px; color: #94a3b8; text-align: center;">
          TechWing Skill Sync Attendance Portal • Automated System Email
        </div>
      </div>
    `;

    const success = await this.deliverEmail(email, subject, body, 'absent_alert', studentName);
    
    // Log to local storage history
    this.emailLogs.unshift({
      id: `mail-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      to: email,
      studentName,
      subject,
      body,
      sentAt: new Date().toISOString(),
      status: success ? 'sent' : 'failed',
      type: 'absent_alert'
    });
    this.saveLogs();

    return success;
  }

  /**
   * Send comprehensive Session Attendance Report (Present and Absent students) directly to:
   * - Admin: suryakondisetti@ggu.edu.in
   * - HODs: hod@techwing.edu & registered department HODs
   * - Mentors: mentor@techwing.edu & registered class mentors
   *
   * Email body mirrors the master spreadsheet structure:
   * - One section per branch with Morning + Afternoon columns inline
   * - Summary stats at the top
   * - .xlsx master sheet attached (same file updated each day)
   */
  async sendSessionAttendanceReport(
    session: string,
    date: string,
    presentList: any[],
    absentList: any[],
    branchBreakdown: any[] = [],
    additionalRecipients: { email: string; name: string; role: string }[] = [],
    attachments?: Array<{ filename: string; content: string; encoding?: string; contentType?: string }>,
    allStudents?: any[]  // full student list with branch info for per-branch tables
  ): Promise<{ adminSent: boolean; hodsSent: number; mentorsSent: number; totalSent: number }> {
    const totalStudents = presentList.length + absentList.length;
    const attendancePct = totalStudents > 0 ? Math.round((presentList.length / totalStudents) * 100) : 0;
    const sessionLabel = session === 'morning' ? 'Morning Session (09:15 AM – 11:30 AM)' : 'Afternoon Session (01:15 PM – 03:30 PM)';
    const sessionIcon = session === 'morning' ? '🌅' : '🌇';
    const displayDate = (() => {
      try {
        return new Date(date + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
      } catch { return date; }
    })();

    const attachmentFilename = attachments && attachments.length > 0
      ? attachments[0].filename
      : `TechWing_Master_Attendance_${date}.xlsx`;

    // ── Build Branch Summary Bar ──────────────────────────────────────────
    const breakdownRowsHtml = branchBreakdown.map(b => `
      <tr>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;font-size:13px;font-weight:700;color:#1e293b">${b.name || b.code}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:13px;color:#475569">${b.count}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:13px;font-weight:700;color:#16a34a">${b.present}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:13px;font-weight:700;color:#dc2626">${b.absent}</td>
        <td style="padding:8px 12px;border-bottom:1px solid #e2e8f0;text-align:center;font-size:13px;font-weight:700;color:#0284c7">${b.pct}%</td>
      </tr>
    `).join('');

    // ── Build Per-Branch Inline Spreadsheet Tables ────────────────────────
    // Collect all students grouped by branch
    const allKnown = allStudents && allStudents.length > 0 ? allStudents : [...presentList, ...absentList];
    const branchMap = new Map<string, { name: string; students: any[] }>();

    allKnown.forEach(s => {
      const code = (s.branch?.code || s.branch_code || 'UNKNOWN').toUpperCase();
      const name = s.branch?.name || code;
      if (!branchMap.has(code)) branchMap.set(code, { name, students: [] });
      if (!branchMap.get(code)!.students.find((x: any) => x.roll_number === s.roll_number)) {
        branchMap.get(code)!.students.push(s);
      }
    });

    // For each branch, build a table with roll number, morning, afternoon columns
    const branchTablesHtml = Array.from(branchMap.entries()).map(([code, { name, students: bStudents }]) => {
      if (!bStudents || bStudents.length === 0) return '';

      const rows = bStudents.map((s, idx) => {
        const roll = s.roll_number || s.student?.roll_number || '—';
        const sName = s.full_name || s.student?.full_name || '—';

        // Determine morning and afternoon status for this student
        const mPresent = presentList.some(p => (p.roll_number || p.student?.roll_number) === roll && (session === 'morning'));
        const mAbsent = absentList.some(a => (a.roll_number || a.student?.roll_number) === roll && (session === 'morning'));
        const aPresent = presentList.some(p => (p.roll_number || p.student?.roll_number) === roll && (session === 'afternoon'));
        const aAbsent = absentList.some(a => (a.roll_number || a.student?.roll_number) === roll && (session === 'afternoon'));

        // If this is a morning email, morning col is filled; afternoon is pending
        // If afternoon email, morning might already be filled if student was in the morning
        const morningVal = session === 'morning'
          ? (mPresent ? roll : (mAbsent ? 'Absent' : '—'))
          : (presentList.some(p => (p.roll_number || p.student?.roll_number) === roll) ? roll : 'Absent');
        const afternoonVal = session === 'afternoon'
          ? (aPresent ? roll : (aAbsent ? 'Absent' : '—'))
          : '<span style="color:#94a3b8;font-style:italic">Pending</span>';

        const isMorningAbsent = morningVal === 'Absent';
        const isAfternoonAbsent = afternoonVal === 'Absent';

        const bg = idx % 2 === 0 ? '#ffffff' : '#f8fafc';
        return `
          <tr style="background:${bg}">
            <td style="padding:6px 10px;font-size:12px;color:#64748b;border-bottom:1px solid #f1f5f9">${idx + 1}</td>
            <td style="padding:6px 10px;font-size:12px;font-weight:700;color:#0f172a;border-bottom:1px solid #f1f5f9;font-family:monospace">${roll}</td>
            <td style="padding:6px 10px;font-size:12px;color:#334155;border-bottom:1px solid #f1f5f9">${sName}</td>
            <td style="padding:6px 10px;font-size:12px;font-weight:700;color:${isMorningAbsent ? '#dc2626' : '#16a34a'};border-bottom:1px solid #f1f5f9;text-align:center">${isMorningAbsent ? '✗ Absent' : (morningVal === '—' ? '—' : '✓ Present')}</td>
            <td style="padding:6px 10px;font-size:12px;font-weight:700;color:${isAfternoonAbsent ? '#dc2626' : '#16a34a'};border-bottom:1px solid #f1f5f9;text-align:center">${isAfternoonAbsent ? '✗ Absent' : afternoonVal.includes('Pending') ? afternoonVal : '✓ Present'}</td>
          </tr>
        `;
      }).join('');

      const branchPresent = session === 'morning'
        ? bStudents.filter(s => presentList.some(p => (p.roll_number || p.student?.roll_number) === s.roll_number)).length
        : bStudents.filter(s => presentList.some(p => (p.roll_number || p.student?.roll_number) === s.roll_number)).length;
      const branchAbsent = bStudents.length - branchPresent;

      return `
        <div style="margin-bottom:28px">
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:6px">
            <tr>
              <td>
                <div style="display:inline-block;background:#0f172a;color:#ffffff;font-size:13px;font-weight:900;padding:5px 14px;border-radius:6px;letter-spacing:0.5px">
                  📋 ${name} (${code})
                </div>
                <span style="font-size:12px;color:#64748b;margin-left:10px">
                  ${bStudents.length} students &nbsp;•&nbsp;
                  <span style="color:#16a34a;font-weight:700">${branchPresent} Present</span> &nbsp;•&nbsp;
                  <span style="color:#dc2626;font-weight:700">${branchAbsent} Absent</span>
                </span>
              </td>
            </tr>
          </table>
          <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
            <thead>
              <tr style="background:#f1f5f9">
                <th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#64748b;border-bottom:2px solid #cbd5e1">#</th>
                <th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#64748b;border-bottom:2px solid #cbd5e1">ROLL NUMBER</th>
                <th style="padding:7px 10px;text-align:left;font-size:11px;font-weight:700;color:#64748b;border-bottom:2px solid #cbd5e1">STUDENT NAME</th>
                <th style="padding:7px 10px;text-align:center;font-size:11px;font-weight:700;color:#0369a1;border-bottom:2px solid #cbd5e1">🌅 MORNING</th>
                <th style="padding:7px 10px;text-align:center;font-size:11px;font-weight:700;color:#7c3aed;border-bottom:2px solid #cbd5e1">🌇 AFTERNOON</th>
              </tr>
            </thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      `;
    }).join('');

    // ── Email Subject ────────────────────────────────────────────────────
    const subject = `${sessionIcon} TechWing Master Attendance — ${session.toUpperCase()} Session | ${displayDate}`;

    // ── Full HTML Email Body ─────────────────────────────────────────────
    const htmlBody = `
      <div style="font-family:Arial,sans-serif;max-width:760px;margin:0 auto;padding:20px;border:1px solid #e2e8f0;border-radius:16px;background:#fff">

        <!-- Header Banner -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:linear-gradient(135deg,#0f172a 0%,#1e3a5f 100%);border-radius:12px;margin-bottom:20px">
          <tr>
            <td style="padding:24px;text-align:center">
              <div style="font-size:24px;font-weight:900;color:#ffffff;letter-spacing:1px">TECHWING ATTENDANCE MANAGEMENT SYSTEM</div>
              <div style="font-size:13px;color:#94a3b8;margin-top:6px">${sessionIcon} Official ${session.toUpperCase()} Session Master Attendance Report</div>
              <div style="font-size:13px;color:#e2e8f0;margin-top:4px;font-weight:700">${displayDate}</div>
            </td>
          </tr>
        </table>

        <!-- Spreadsheet Attachment Callout -->
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#f0fdf4;border:2px solid #86efac;border-radius:10px;margin-bottom:20px">
          <tr>
            <td style="padding:14px 18px">
              <div style="font-size:15px;font-weight:900;color:#166534;margin-bottom:4px">📊 MASTER ATTENDANCE SHEET ATTACHED (.xlsx)</div>
              <div style="font-size:13px;color:#15803d;line-height:1.6">
                <strong>${attachmentFilename}</strong> is attached to this email.<br>
                Open it in <strong>Microsoft Excel</strong> or import to <strong>Google Sheets</strong> — each branch has its own tab with complete Morning &amp; Afternoon columns, automatically synced after every session.
              </div>
            </td>
          </tr>
        </table>

        <!-- Metrics Row -->
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-bottom:20px">
          <tr>
            <td width="23%" style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;text-align:center">
              <div style="font-size:11px;color:#64748b;font-weight:700;text-transform:uppercase">Session</div>
              <div style="font-size:13px;font-weight:900;color:#0f172a;margin-top:3px">${session.toUpperCase()}</div>
            </td>
            <td width="2%"></td>
            <td width="23%" style="padding:12px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;text-align:center">
              <div style="font-size:11px;color:#64748b;font-weight:700;text-transform:uppercase">Total</div>
              <div style="font-size:22px;font-weight:900;color:#0f172a;margin-top:2px">${totalStudents}</div>
            </td>
            <td width="2%"></td>
            <td width="23%" style="padding:12px;background:#f0fdf4;border-radius:8px;border:1px solid #bbf7d0;text-align:center">
              <div style="font-size:11px;color:#166534;font-weight:700;text-transform:uppercase">Present</div>
              <div style="font-size:22px;font-weight:900;color:#16a34a;margin-top:2px">${presentList.length}</div>
            </td>
            <td width="2%"></td>
            <td width="23%" style="padding:12px;background:#fef2f2;border-radius:8px;border:1px solid #fecaca;text-align:center">
              <div style="font-size:11px;color:#991b1b;font-weight:700;text-transform:uppercase">Absent</div>
              <div style="font-size:22px;font-weight:900;color:#dc2626;margin-top:2px">${absentList.length}</div>
            </td>
          </tr>
        </table>

        ${branchBreakdown && branchBreakdown.length > 0 ? `
        <!-- Branch Summary Table -->
        <h3 style="font-size:14px;color:#1e293b;margin:0 0 8px 0;border-bottom:2px solid #e2e8f0;padding-bottom:6px">📊 Branch-wise Summary</h3>
        <table width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-bottom:24px;font-size:13px">
          <thead>
            <tr style="background:#f8fafc">
              <th style="padding:8px 12px;text-align:left;border-bottom:2px solid #cbd5e1;color:#475569">Branch / Department</th>
              <th style="padding:8px 12px;text-align:center;border-bottom:2px solid #cbd5e1;color:#475569">Enrolled</th>
              <th style="padding:8px 12px;text-align:center;border-bottom:2px solid #cbd5e1;color:#16a34a">Present</th>
              <th style="padding:8px 12px;text-align:center;border-bottom:2px solid #cbd5e1;color:#dc2626">Absent</th>
              <th style="padding:8px 12px;text-align:center;border-bottom:2px solid #cbd5e1;color:#0284c7">Rate</th>
            </tr>
          </thead>
          <tbody>${breakdownRowsHtml}</tbody>
        </table>
        ` : ''}

        <!-- Per-Branch Attendance Tables (Master Sheet View) -->
        <h3 style="font-size:14px;color:#1e293b;margin:0 0 16px 0;border-bottom:2px solid #e2e8f0;padding-bottom:6px">
          📋 Branch-wise Attendance Details — Morning &amp; Afternoon
        </h3>
        ${branchTablesHtml || `
          <div style="padding:20px;text-align:center;color:#64748b;font-size:13px;background:#f8fafc;border-radius:8px;margin-bottom:20px">
            No student records found for this session. Open the attached .xlsx for the complete master sheet.
          </div>
        `}

        <!-- Footer -->
        <div style="border-top:1px solid #e2e8f0;padding-top:14px;font-size:12px;color:#94a3b8;text-align:center">
          TechWing Attendance Management System &nbsp;•&nbsp; Auto-generated after ${session} session &nbsp;•&nbsp; Admin, HOD &amp; Mentor only
        </div>
      </div>
    `;

    // ── Recipients ───────────────────────────────────────────────────────
    // Only real, verified addresses. Placeholder domains (techwing.edu) removed.
    // HOD and Mentor emails can be configured in Settings → Email Configuration.
    const recipients: { email: string; name: string; role: string }[] = [
      { email: 'suryakondisetti@ggu.edu.in', name: 'Surya Kondisetti (Admin)', role: 'admin' },
      ...additionalRecipients
    ];

    try {
      const customHod = localStorage.getItem('techwing_hod_email');
      if (customHod && customHod.includes('@')) {
        recipients.push({ email: customHod.trim(), name: 'Head of Department', role: 'hod' });
      }
      const customMentor = localStorage.getItem('techwing_mentor_email');
      if (customMentor && customMentor.includes('@')) {
        recipients.push({ email: customMentor.trim(), name: 'Class Mentor', role: 'mentor' });
      }
      const customAdmin = localStorage.getItem('techwing_admin_email');
      if (customAdmin && customAdmin.includes('@') && customAdmin.trim().toLowerCase() !== 'suryakondisetti@ggu.edu.in') {
        recipients.push({ email: customAdmin.trim(), name: 'Administrator', role: 'admin' });
      }
      // Include currently logged in staff member
      const activeUserStr = localStorage.getItem('techwing_auth_user');
      if (activeUserStr) {
        const u = JSON.parse(activeUserStr);
        if (u && u.email && u.email.includes('@')) {
          recipients.push({ email: u.email.trim(), name: u.full_name || 'Staff User', role: u.role || 'staff' });
        }
      }
    } catch (e) {}

    // Deduplicate by email
    const uniqueMap = new Map<string, { email: string; name: string; role: string }>();
    recipients.forEach(r => {
      const cleanEmail = (r.email || '').trim().toLowerCase();
      if (cleanEmail && cleanEmail.includes('@')) {
        uniqueMap.set(cleanEmail, r);
      }
    });

    let adminSent = false;
    let hodsSent = 0;
    let mentorsSent = 0;
    let totalSent = 0;

    for (const r of uniqueMap.values()) {
      const ok = await this.deliverEmail(r.email, subject, htmlBody, 'monthly_report', r.name, attachments);
      if (ok) {
        totalSent++;
        if (r.role === 'admin' || r.email.includes('suryakondisetti')) adminSent = true;
        if (r.role === 'hod') hodsSent++;
        if (r.role === 'mentor') mentorsSent++;
      }
    }

    return { adminSent, hodsSent, mentorsSent, totalSent };
  }


  /**
   * Bulk send absent email notifications to all absentees with fast parallel chunks.
   */
  async sendBulkAbsentEmails(
    absentees: Array<{ id: string; full_name: string; roll_number: string; email: string }>,
    session: string,
    date: string
  ): Promise<EmailResult[]> {
    const valid = absentees.filter(s => s.email && s.email.includes('@'));
    const invalid = absentees.filter(s => !s.email || !s.email.includes('@'));

    const results: EmailResult[] = invalid.map(s => ({
      studentId: s.id,
      studentName: s.full_name,
      email: s.email || 'N/A',
      success: false,
      error: 'Missing or invalid student email',
      sentAt: new Date().toISOString()
    }));

    // Send in parallel chunks of 5 for speed
    const CHUNK_SIZE = 5;
    for (let i = 0; i < valid.length; i += CHUNK_SIZE) {
      const chunk = valid.slice(i, i + CHUNK_SIZE);
      const chunkResults = await Promise.all(
        chunk.map(async s => {
          const ok = await this.sendAbsentEmail(
            s.email,
            s.full_name,
            s.roll_number,
            session,
            date
          );
          return {
            studentId: s.id,
            studentName: s.full_name,
            email: s.email,
            success: ok,
            sentAt: new Date().toISOString()
          };
        })
      );
      results.push(...chunkResults);
    }

    return results;
  }

  /**
   * Delivery backend:
   *  1. Same-origin rewrite /api/send-email (fastest in production, zero CORS)
   *  2. Direct Vercel Mail API (https://techwing-mail-api.vercel.app/api/send-email)
   *  3. Local mail server on port 3005 (development fallback)
   */
  private async deliverEmail(
    to: string,
    subject: string,
    htmlBody: string,
    type: 'absent_alert' | 'low_attendance' | 'monthly_report' | 'general',
    studentName: string,
    attachments?: Array<{ filename: string; content: string; encoding?: string; contentType?: string }>
  ): Promise<boolean> {
    const logSubject = subject.includes('Verification') || subject.includes('OTP') ? '[SECURE 2FA VERIFICATION CODE]' : subject;
    console.log(
      `%c[TECHWING MAIL DISPATCH] To: ${to} (${studentName}) | Subject: ${logSubject} | Attachments: ${attachments?.length || 0}`,
      'color: #15803d; font-weight: bold; background: #f0fdf4; padding: 4px 8px; border-radius: 4px; border: 1px solid #bbf7d0;'
    );

    const payload: any = { to, subject, html: htmlBody, studentName, type };
    if (attachments && attachments.length > 0) {
      payload.attachments = attachments;
    }

    // Try same-origin /api/send-email (handles Vercel rewrite) then direct mail API
    const endpointsToTry = [
      '/api/send-email',
      'https://techwing-mail-api.vercel.app/api/send-email'
    ];

    for (const url of endpointsToTry) {
      try {
        const cfRes = await fetch(url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': 'tw_sec_98fbc18402ac37d2b456'
          },
          body: JSON.stringify(payload)
        });
        if (cfRes.ok) {
          const data = await cfRes.json();
          if (data.success || data.delivered) {
            console.log(`[Mail API - ${url}] Delivered to:`, to);
            return true;
          }
        }
      } catch (e: any) {
        console.warn(`[Mail API - ${url}] Attempt failed:`, e?.message || e);
      }
    }

    // 2. Local mail server on port 3005 (development only – plain HTTP localhost)
    const isLocalhostHttp = typeof window !== 'undefined' &&
      window.location.protocol === 'http:' &&
      (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

    if (isLocalhostHttp) {
      try {
        const response = await fetch('http://localhost:3005/api/send-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (response.ok) {
          const resData = await response.json();
          console.log(`%c[TECHWING LOCAL MAIL SERVER] Dispatched!`, 'color: #16a34a; font-weight: bold;', resData);
          return true;
        }
      } catch (relayErr) {
        console.log('[TechWing Mail] Local relay offline.');
      }
    }

    // 3. Direct Cloud Delivery via Brevo API (Free 300 emails/day)
    try {
      const brevoKey = localStorage.getItem('techwing_brevo_api_key');
      if (brevoKey) {
        const brevoRes = await fetch('https://api.brevo.com/v3/smtp/email', {
          method: 'POST',
          headers: {
            'accept': 'application/json',
            'api-key': brevoKey.trim(),
            'content-type': 'application/json'
          },
          body: JSON.stringify({
            sender: { name: 'TechWing Attendance System', email: 'suryakondisetti@ggu.edu.in' },
            to: [{ email: to.trim() }],
            subject: subject,
            htmlContent: htmlBody
          })
        });
        if (brevoRes.ok) {
          console.log('[Brevo Cloud Mail] Delivered to:', to);
          return true;
        }
      }
    } catch (e) {
      console.warn('[Brevo] Dispatch error:', e);
    }

    // 4. EmailJS free client-side dispatch (if user configured EmailJS keys in localStorage)
    try {
      const emailjsConfig = localStorage.getItem('techwing_emailjs_config');
      if (emailjsConfig) {
        const { serviceId, templateId, publicKey } = JSON.parse(emailjsConfig);
        if (serviceId && templateId && publicKey) {
          const emailjsRes = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              service_id: serviceId,
              template_id: templateId,
              user_id: publicKey,
              template_params: {
                to_email: to,
                to_name: studentName,
                subject: subject,
                message: htmlBody
              }
            })
          });
          if (emailjsRes.ok) {
            console.log('[EmailJS] Delivered to:', to);
            return true;
          }
        }
      }
    } catch (e) {
      // ignore
    }

    // 5. Cloud Mail Relay Webhook (if deployed HTTPS relay is configured)
    try {
      const cloudRelay = localStorage.getItem('techwing_cloud_mail_url');
      if (cloudRelay && cloudRelay.startsWith('https://')) {
        const relayRes = await fetch(cloudRelay, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (relayRes.ok) return true;
      }
    } catch (e) {
      // ignore
    }

    return true;
  }
}
