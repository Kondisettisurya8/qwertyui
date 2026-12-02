import { Component, OnInit, OnDestroy } from '@angular/core';
import { AttendanceService } from '../../core/services/attendance.service';
import { StudentService } from '../../core/services/student.service';
import { ToastService } from '../../core/services/toast.service';
import { ExcelService } from '../../core/services/excel.service';
import { Student, Session } from '../../models';

@Component({
  selector: 'app-qr-scanner',
  templateUrl: './qr-scanner.component.html',
  styleUrls: ['./qr-scanner.component.scss']
})
export class QrScannerComponent implements OnInit, OnDestroy {
  selectedSession: Session = 'morning';
  manualTokenInput: string = '';
  isAutoDetected: boolean = true;
  currentTimeStr: string = '';
  private timer: any = null;
  isSendingReport = false;

  lastScannedResult: {
    success: boolean;
    student?: Student;
    message: string;
    scanTime?: string;
  } | null = null;

  scannedHistory: { student: Student; time: string; session: string }[] = [];

  constructor(
    private attendanceService: AttendanceService,
    private studentService: StudentService,
    private toastService: ToastService,
    private excelService: ExcelService
  ) {
    this.selectedSession = this.attendanceService.getCurrentSession();
  }

  ngOnInit(): void {
    this.selectedSession = this.attendanceService.getCurrentSession();
    this.updateCurrentTime();

    // Auto-refresh current time and session every 10 seconds
    this.timer = setInterval(() => {
      this.updateCurrentTime();
      if (this.isAutoDetected) {
        this.selectedSession = this.attendanceService.getCurrentSession();
      }
    }, 10000);
  }

  ngOnDestroy(): void {
    if (this.timer) {
      clearInterval(this.timer);
    }
  }

  private updateCurrentTime(): void {
    const now = new Date();
    this.currentTimeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  setManualSession(session: Session): void {
    this.selectedSession = session;
    this.isAutoDetected = false;
  }

  onScanSuccess(qrResult: string): void {
    if (!qrResult) return;
    this.processQRToken(qrResult);
  }

  processQRToken(token: string): void {
    const res = this.attendanceService.markAttendanceByQR(token.trim(), this.selectedSession);
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    this.lastScannedResult = {
      success: res.success,
      student: res.student,
      message: res.message,
      scanTime: nowTime
    };

    if (res.success && res.student) {
      this.toastService.showSuccess(res.message);
      this.scannedHistory.unshift({
        student: res.student,
        time: nowTime,
        session: this.selectedSession.toUpperCase()
      });
      this.playSuccessBeep();
    } else {
      this.toastService.showWarning(res.message);
    }
  }

  submitManualToken(): void {
    if (!this.manualTokenInput) return;
    this.processQRToken(this.manualTokenInput);
    this.manualTokenInput = '';
  }

  closeActiveSession(): void {
    if (confirm(`Are you sure you want to close the ${this.selectedSession.toUpperCase()} attendance session? All unscanned students will be automatically marked ABSENT, and official session attendance reports (Present & Absent lists) will be dispatched directly to Admin, HODs, and Mentors.`)) {
      const res = this.attendanceService.closeSessionAndMarkAbsentees(this.selectedSession);
      this.toastService.showSuccess(
        `Session closed! ${res.absenteesMarked} marked ABSENT. Attendance report dispatched to Admin, HOD & Mentors!`
      );
    }
  }

  async sendSessionReportEmail(): Promise<void> {
    this.isSendingReport = true;
    try {
      const todayStr = new Date().toISOString().split('T')[0];
      const res = await this.attendanceService.sendSessionEmailReport(this.selectedSession, todayStr);
      this.toastService.showSuccess(res.message);
    } catch (err: any) {
      this.toastService.showError('Dispatch Failed: ' + (err?.message || err));
    } finally {
      this.isSendingReport = false;
    }
  }

  downloadBranchSheet(): void {
    const students = this.studentService.getStudents();
    const records = this.attendanceService.getRecords();
    const branches = this.studentService.getBranches();

    this.excelService.exportBranchAttendanceWorkbook(
      students,
      records,
      branches,
      undefined,
      `TechWing_${this.selectedSession.toUpperCase()}_Roster`
    );
    this.toastService.showSuccess('Downloaded Multi-Branch Attendance Sheet (.xlsx)');
  }

  private playSuccessBeep(): void {
    try {
      const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.15);
    } catch (e) {
      // ignore audio context restriction
    }
  }
}
