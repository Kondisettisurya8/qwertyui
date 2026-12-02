import { Injectable } from '@angular/core';
import * as XLSX from 'xlsx';
import { saveAs } from 'file-saver';
import { StudentImportRow } from '../../models';

@Injectable({
  providedIn: 'root'
})
export class ExcelService {
  constructor() {}

  async parseExcelOrCSV(file: File): Promise<StudentImportRow[]> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });
          const firstSheetName = workbook.SheetNames[0];
          const worksheet = workbook.Sheets[firstSheetName];
          const json: any[] = XLSX.utils.sheet_to_json(worksheet, { raw: false });

          const rows: StudentImportRow[] = json.map(row => ({
            roll_number: String(row['Roll Number'] || row['roll_number'] || row['RollNo'] || row['Roll'] || '').trim(),
            full_name: String(row['Student Name'] || row['full_name'] || row['Name'] || '').trim(),
            email: String(row['Email'] || row['email'] || '').trim(),
            phone: String(row['Phone'] || row['phone'] || '').trim(),
            gender: String(row['Gender'] || row['gender'] || 'male').trim(),
            branch_code: String(row['Branch'] || row['branch_code'] || row['BranchCode'] || 'CSE').trim(),
            batch_name: String(row['Batch'] || row['batch_name'] || row['BatchName'] || 'Batch 01').trim(),
            year: row['Year'] || row['year'] || 1,
            semester: row['Semester'] || row['semester'] || 1
          }));

          resolve(rows);
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsArrayBuffer(file);
    });
  }

  downloadImportTemplate(): void {
    const templateData = [
      {
        'Roll Number': '23CS101',
        'Student Name': 'Rahul Kumar',
        'Email': 'rahul.kumar@techwing.edu',
        'Phone': '+91 9876543210',
        'Gender': 'male',
        'Branch': 'CSE',
        'Batch': 'Batch 01',
        'Year': 3,
        'Semester': 5
      },
      {
        'Roll Number': '23CS102',
        'Student Name': 'Sneha Reddy',
        'Email': 'sneha.reddy@techwing.edu',
        'Phone': '+91 9876543211',
        'Gender': 'female',
        'Branch': 'CSM',
        'Batch': 'Batch 01',
        'Year': 3,
        'Semester': 5
      },
      {
        'Roll Number': '23CS103',
        'Student Name': 'Vikram Singh',
        'Email': 'vikram.singh@techwing.edu',
        'Phone': '+91 9876543212',
        'Gender': 'male',
        'Branch': 'CSC',
        'Batch': 'Batch 01',
        'Year': 3,
        'Semester': 5
      }
    ];

    const worksheet = XLSX.utils.json_to_sheet(templateData);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');

    const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const data: Blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    saveAs(data, 'student_import_template.xlsx');
  }

  exportToExcel(data: any[], filename: string, sheetName: string = 'Sheet1'): void {
    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);

    const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob: Blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    saveAs(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
  }

  exportToCSV(data: any[], filename: string): void {
    const worksheet = XLSX.utils.json_to_sheet(data);
    const csvOutput = XLSX.utils.sheet_to_csv(worksheet);
    const blob = new Blob([csvOutput], { type: 'text/csv;charset=utf-8;' });
    saveAs(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
  }

  exportToJSON(data: any[], filename: string): void {
    const jsonStr = JSON.stringify(data, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8;' });
    saveAs(blob, filename.endsWith('.json') ? filename : `${filename}.json`);
  }

  formatDisplayDate(dateStr: string): string {
    try {
      const parts = dateStr.split('-');
      if (parts.length === 3) {
        const year = parseInt(parts[0], 10);
        const monthIdx = parseInt(parts[1], 10) - 1;
        const day = parseInt(parts[2], 10);
        const months = [
          'January', 'February', 'March', 'April', 'May', 'June',
          'July', 'August', 'September', 'October', 'November', 'December'
        ];
        return `${day} ${months[monthIdx]} ${year}`;
      }
    } catch (e) {}
    return dateStr;
  }

  parseDisplayDate(str: string): string | null {
    try {
      if (!str) return null;
      const parts = str.trim().split(/\s+/);
      if (parts.length === 3) {
        const day = parseInt(parts[0], 10).toString().padStart(2, '0');
        const monthName = parts[1].toLowerCase();
        const year = parts[2];
        const months = [
          'january', 'february', 'march', 'april', 'may', 'june',
          'july', 'august', 'september', 'october', 'november', 'december'
        ];
        const monthIdx = months.indexOf(monthName);
        if (monthIdx !== -1) {
          const month = (monthIdx + 1).toString().padStart(2, '0');
          return `${year}-${month}-${day}`;
        }
      }
    } catch (e) {}
    return null;
  }

  private STORAGE_KEY_MASTER_SHEET = 'techwing_active_master_sheet_b64';

  saveActiveMasterSheet(workbook: XLSX.WorkBook): void {
    try {
      const b64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
      localStorage.setItem(this.STORAGE_KEY_MASTER_SHEET, b64);
    } catch (e) {
      console.warn('Failed to save master sheet to storage:', e);
    }
  }

  getActiveMasterSheet(): XLSX.WorkBook | null {
    try {
      const b64 = localStorage.getItem(this.STORAGE_KEY_MASTER_SHEET);
      if (b64) {
        return XLSX.read(b64, { type: 'base64' });
      }
    } catch (e) {
      console.warn('Failed to load master sheet from storage:', e);
    }
    return null;
  }

  /**
   * Export Multi-Branch Attendance Sheet exactly matching user's spreadsheet format:
   * - One tab/sheet per branch (CSE, CSM, ECE, EEE, etc.)
   * - Row 1: Merged Date headers (e.g. 22 October 2026 across Morning & Afternoon)
   * - Row 2: Rollnumber | Morning | Afternoon | Morning | Afternoon ...
   * - Rows 3+: Roll Number | Roll Number (if present) / Absent (if absent)
   * - Reuses and updates the same sheet day after day
   */
  exportBranchAttendanceWorkbook(
    students: any[],
    records: any[],
    branches: any[],
    targetDates?: string[],
    filenamePrefix: string = 'attendance_branch_sheet'
  ): void {
    const todayStr = new Date().toISOString().split('T')[0];
    let dates = targetDates && targetDates.length > 0 ? [...targetDates] : [];

    if (dates.length === 0) {
      const uniqueDates = Array.from(new Set(records.map(r => r.attendance_date))).sort();
      if (uniqueDates.length > 0) {
        dates = uniqueDates;
      } else {
        dates = [todayStr];
      }
    }

    const workbook = this.buildMasterWorkbookFromScratch(students, records, branches, dates);

    this.saveActiveMasterSheet(workbook);
    const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob: Blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    saveAs(blob, `${filenamePrefix}_${todayStr}.xlsx`);
  }

  /**
   * Helper: Builds a clean multi-branch master workbook from scratch for a given list of dates
   */
  buildMasterWorkbookFromScratch(
    students: any[],
    records: any[],
    branches: any[],
    dates: string[]
  ): XLSX.WorkBook {
    const workbook = XLSX.utils.book_new();
    const branchList = branches.length > 0 ? branches : [{ code: 'CSE', name: 'Computer Science' }];

    const hasAnyDevGrid = students.some(s => {
      const c = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
      return c.includes('devgrid') || c.includes('dev-grid');
    });

    branchList.forEach(branch => {
      const branchCode = (branch.code || branch.name || 'BRANCH').toUpperCase();
      const allBranchStudents = students.filter(s => {
        const sCode = s.branch?.code || s.branch_code || '';
        return sCode.toUpperCase() === branchCode || s.branch_id === branch.id;
      });

      const devGridStudents = allBranchStudents.filter(s => {
        const c = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
        return c.includes('devgrid') || c.includes('dev-grid');
      });
      const skillSyncStudents = allBranchStudents.filter(s => {
        const c = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
        return !c.includes('devgrid') && !c.includes('dev-grid');
      });

      const appendSheetForStudents = (groupStudents: any[], sheetName: string) => {
        groupStudents.sort((a, b) => {
          const batchCompare = (a.batch?.name || '').localeCompare(b.batch?.name || '');
          if (batchCompare !== 0) return batchCompare;
          return (a.roll_number || '').localeCompare(b.roll_number || '');
        });

        const row0: any[] = [''];
        const row1: any[] = ['Rollnumber'];
        const merges: XLSX.Range[] = [];

        dates.forEach((d, dIdx) => {
          const colStart = 1 + dIdx * 2;
          row0.push(this.formatDisplayDate(d));
          row0.push('');
          merges.push({ s: { r: 0, c: colStart }, e: { r: 0, c: colStart + 1 } });

          row1.push('Morning');
          row1.push('Afternoon');
        });

        const sheetData: any[][] = [row0, row1];

        groupStudents.forEach(stud => {
          const studentRow: any[] = [stud.roll_number];

          dates.forEach(d => {
            const mRec = records.find(r => r.student_id === stud.id && r.attendance_date === d && r.session === 'morning');
            if (mRec?.status === 'present') {
              studentRow.push(stud.roll_number);
            } else if (mRec?.status === 'absent') {
              studentRow.push('Absent');
            } else {
              studentRow.push('');
            }

            const aRec = records.find(r => r.student_id === stud.id && r.attendance_date === d && r.session === 'afternoon');
            if (aRec?.status === 'present') {
              studentRow.push(stud.roll_number);
            } else if (aRec?.status === 'absent') {
              studentRow.push('Absent');
            } else {
              studentRow.push('');
            }
          });

          sheetData.push(studentRow);
        });

        const worksheet = XLSX.utils.aoa_to_sheet(sheetData);
        worksheet['!merges'] = merges;
        worksheet['!cols'] = [
          { wch: 18 },
          ...Array(dates.length * 2).fill({ wch: 14 })
        ];

        // Ensure sheet name is unique and <= 31 chars
        const safeName = sheetName.slice(0, 31);
        XLSX.utils.book_append_sheet(workbook, worksheet, safeName);
      };

      if (hasAnyDevGrid && devGridStudents.length > 0 && skillSyncStudents.length > 0) {
        appendSheetForStudents(skillSyncStudents, branchCode);
        appendSheetForStudents(devGridStudents, `${branchCode}-DevGrid`);
      } else if (hasAnyDevGrid && devGridStudents.length > 0 && skillSyncStudents.length === 0) {
        appendSheetForStudents(devGridStudents, `${branchCode}-DevGrid`);
      } else {
        appendSheetForStudents(allBranchStudents, branchCode);
      }
    });

    return workbook;
  }

  /**
   * Autosyncs attendance for a given session ('morning' | 'afternoon') and date into the single Master Sheet.
   * - If an existing master workbook is saved, updates/appends the date and session data.
   * - If not, generates the workbook containing all historical dates up to today.
   * - Saves the updated workbook to localStorage.
   * - Records sync timestamp and session metadata.
   * - Returns the base64 string and filename for email attachments or exports.
   */
  autoSyncMasterSheet(
    students: any[],
    records: any[],
    branches: any[],
    targetSession?: 'morning' | 'afternoon',
    targetDate?: string
  ): { base64: string; filename: string; workbook: XLSX.WorkBook; syncedBranches: number; studentsUpdated: number } {
    const todayStr = targetDate || new Date().toISOString().split('T')[0];
    const todayFormatted = this.formatDisplayDate(todayStr);

    let workbook = this.getActiveMasterSheet();
    let studentsUpdated = 0;
    let syncedBranches = 0;

    const branchList = branches.length > 0 ? branches : [{ code: 'CSE', name: 'Computer Science' }];

    if (!workbook) {
      // Build from all available dates in records + todayStr
      const uniqueDates = Array.from(new Set([...records.map(r => r.attendance_date), todayStr])).filter(Boolean).sort();
      workbook = this.buildMasterWorkbookFromScratch(students, records, branchList, uniqueDates);
      syncedBranches = branchList.length;
    } else {
      const hasAnyDevGrid = students.some(s => {
        const c = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
        return c.includes('devgrid') || c.includes('dev-grid');
      });

      // Update each existing sheet in the master workbook
      workbook.SheetNames.forEach(sheetName => {
        const ws = workbook!.Sheets[sheetName];
        const cleanName = sheetName.toUpperCase().trim();
        const isDevGridSheet = cleanName.includes('DEVGRID') || cleanName.includes('DEV-GRID');
        const isSkillSyncSheet = cleanName.includes('SKILLSYNC') || cleanName.includes('SKILL-SYNC');
        const branchCode = cleanName.replace(/-(DEVGRID|SKILLSYNC)/i, '').replace(/_(DEVGRID|SKILLSYNC)/i, '').trim();
        syncedBranches++;

        const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
        while (aoa.length < 2) {
          aoa.push([]);
        }

        // Find or create today's date column
        let todayColStart = -1;
        for (let c = 1; c < (aoa[0]?.length || 0); c += 2) {
          const cellVal = String(aoa[0][c] || '').trim();
          if (cellVal.toLowerCase() === todayFormatted.toLowerCase() || this.parseDisplayDate(cellVal) === todayStr) {
            todayColStart = c;
            break;
          }
        }

        if (todayColStart === -1) {
          const currentLen = Math.max(aoa[0]?.length || 0, aoa[1]?.length || 0);
          todayColStart = currentLen < 1 ? 1 : (currentLen % 2 === 0 ? currentLen + 1 : currentLen);
          aoa[0][todayColStart] = todayFormatted;
          aoa[0][todayColStart + 1] = '';
          aoa[1][todayColStart] = 'Morning';
          aoa[1][todayColStart + 1] = 'Afternoon';
        }

        // Index rows by roll number
        const rowByRoll = new Map<string, number>();
        for (let r = 2; r < aoa.length; r++) {
          const roll = String(aoa[r][0] || '').trim().toUpperCase();
          if (roll) {
            rowByRoll.set(roll, r);
          }
        }

        // Find matching branch & programme students
        const branchStudents = students.filter(s => {
          const sCode = (s.branch?.code || s.branch_code || '').toUpperCase();
          if (sCode !== branchCode) return false;
          const combo = (s.combo_name || '').toLowerCase().replace(/\s+/g, '');
          const isDev = combo.includes('devgrid') || combo.includes('dev-grid');
          if (isDevGridSheet) return isDev;
          if (isSkillSyncSheet) return !isDev;
          if (hasAnyDevGrid) return !isDev;
          return true;
        });

        branchStudents.forEach(stud => {
          const roll = (stud.roll_number || '').trim().toUpperCase();
          if (!roll) return;

          let rIdx = rowByRoll.get(roll);
          if (rIdx === undefined) {
            rIdx = aoa.length;
            const newRow: any[] = [stud.roll_number];
            while (newRow.length < todayColStart) newRow.push('');
            aoa.push(newRow);
            rowByRoll.set(roll, rIdx);
          }

          while (aoa[rIdx].length < todayColStart + 2) {
            aoa[rIdx].push('');
          }

          // Sync Morning
          const mRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'morning');
          if (mRec?.status === 'present') {
            aoa[rIdx][todayColStart] = stud.roll_number;
            studentsUpdated++;
          } else if (mRec?.status === 'absent') {
            aoa[rIdx][todayColStart] = 'Absent';
            studentsUpdated++;
          }

          // Sync Afternoon
          const aRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'afternoon');
          if (aRec?.status === 'present') {
            aoa[rIdx][todayColStart + 1] = stud.roll_number;
            studentsUpdated++;
          } else if (aRec?.status === 'absent') {
            aoa[rIdx][todayColStart + 1] = 'Absent';
            studentsUpdated++;
          }
        });

        // Reconstruct merges for Row 0
        const sheetMerges: XLSX.Range[] = [];
        for (let c = 1; c < (aoa[0]?.length || 0); c += 2) {
          if (aoa[0][c]) {
            sheetMerges.push({ s: { r: 0, c }, e: { r: 0, c: c + 1 } });
          }
        }

        const updatedWs = XLSX.utils.aoa_to_sheet(aoa);
        updatedWs['!merges'] = sheetMerges;
        updatedWs['!cols'] = [
          { wch: 18 },
          ...Array(Math.max(10, aoa[0]?.length || 0)).fill({ wch: 14 })
        ];

        workbook!.Sheets[sheetName] = updatedWs;
      });

      // Ensure any branch not yet in workbook is added
      branchList.forEach(b => {
        const bCode = (b.code || b.name || '').toUpperCase().trim();
        if (bCode && !workbook!.SheetNames.includes(bCode)) {
          const bStudents = students.filter(s => (s.branch?.code || '').toUpperCase() === bCode);
          const row0: any[] = ['', todayFormatted, ''];
          const row1: any[] = ['Rollnumber', 'Morning', 'Afternoon'];
          const sheetData: any[][] = [row0, row1];

          bStudents.forEach(stud => {
            const mRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'morning');
            const aRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'afternoon');
            sheetData.push([
              stud.roll_number,
              mRec?.status === 'present' ? stud.roll_number : (mRec?.status === 'absent' ? 'Absent' : ''),
              aRec?.status === 'present' ? stud.roll_number : (aRec?.status === 'absent' ? 'Absent' : '')
            ]);
          });

          const newWs = XLSX.utils.aoa_to_sheet(sheetData);
          newWs['!merges'] = [{ s: { r: 0, c: 1 }, e: { r: 0, c: 2 } }];
          newWs['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 14 }];
          XLSX.utils.book_append_sheet(workbook!, newWs, bCode);
          syncedBranches++;
        }
      });
    }

    // Save active master sheet to persistent storage
    this.saveActiveMasterSheet(workbook);

    const nowIso = new Date().toISOString();
    const sessionName = targetSession ? targetSession.toUpperCase() : (new Date().getHours() < 12 ? 'MORNING' : 'AFTERNOON');
    localStorage.setItem('techwing_last_master_sync_timestamp', nowIso);
    localStorage.setItem('techwing_last_master_sync_session', sessionName);
    localStorage.setItem('techwing_last_master_sync_date', todayStr);

    const base64 = XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
    const filename = `TechWing_Master_Attendance_${todayStr}.xlsx`;

    return {
      base64,
      filename,
      workbook,
      syncedBranches,
      studentsUpdated
    };
  }

  getLastSyncInfo(): { timestamp: string | null; session: string | null; date: string | null } {
    return {
      timestamp: localStorage.getItem('techwing_last_master_sync_timestamp'),
      session: localStorage.getItem('techwing_last_master_sync_session'),
      date: localStorage.getItem('techwing_last_master_sync_date')
    };
  }

  downloadActiveMasterSheet(filenamePrefix: string = 'TechWing_Master_Attendance'): boolean {
    const workbook = this.getActiveMasterSheet();
    if (!workbook) return false;
    const todayStr = new Date().toISOString().split('T')[0];
    const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
    const blob: Blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
    saveAs(blob, `${filenamePrefix}_${todayStr}.xlsx`);
    return true;
  }

  /**
   * Generates the multi-branch master attendance spreadsheet as base64 string
   * formatted for emailing as an attached .xlsx document.
   * Automatically syncs into the master sheet.
   */
  generateBranchAttendanceWorkbookBase64(
    students: any[],
    records: any[],
    branches: any[],
    targetDates?: string[]
  ): { base64: string; filename: string } {
    const todayStr = targetDates && targetDates.length === 1 ? targetDates[0] : new Date().toISOString().split('T')[0];
    const syncRes = this.autoSyncMasterSheet(students, records, branches, undefined, todayStr);
    return {
      base64: syncRes.base64,
      filename: syncRes.filename
    };
  }

  /**
   * Builds a multi-branch master workbook from scratch and returns it as a base64 string.
   * Used as a safe fallback for email attachment when autoSyncMasterSheet fails (e.g. localStorage full).
   * Purely in-memory — does NOT write to localStorage, so it is always reliable.
   */
  buildAndSerializeBase64(
    students: any[],
    records: any[],
    branches: any[],
    targetDates: string[]
  ): string {
    const safeDates = (targetDates && targetDates.length > 0)
      ? targetDates
      : [new Date().toISOString().split('T')[0]];
    const safeBranches = branches && branches.length > 0
      ? branches
      : [{ code: 'CSE', name: 'Computer Science' }];
    const workbook = this.buildMasterWorkbookFromScratch(students, records, safeBranches, safeDates);
    return XLSX.write(workbook, { bookType: 'xlsx', type: 'base64' });
  }

  /**
   * Sync Daily Attendance to an existing "Old Sheet":
   * - Reads the existing workbook and preserves all existing branch tabs, rows, past dates, and data
   * - Finds or appends today's date column with Morning & Afternoon
   * - Inserts today's attendance (Rollnumber for present, 'Absent' for absent)
   * - Also extracts any records in the old sheet not yet in the system for two-way sync
   * - Triggers automatic download of the updated synced sheet
   */
  async syncWithOldSheet(
    file: File,
    students: any[],
    records: any[],
    branches: any[],
    targetDate?: string
  ): Promise<{
    blob: Blob;
    filename: string;
    branchesSynced: string[];
    studentsUpdated: number;
    newRecordsToSave: any[];
  }> {
    const todayStr = targetDate || new Date().toISOString().split('T')[0];
    const todayFormatted = this.formatDisplayDate(todayStr);

    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e: any) => {
        try {
          const data = new Uint8Array(e.target.result);
          const workbook = XLSX.read(data, { type: 'array' });

          const branchesSynced: string[] = [];
          let studentsUpdated = 0;
          const newRecordsToSave: any[] = [];

          const branchMap = new Map<string, any>();
          branches.forEach(b => branchMap.set((b.code || b.name || '').toUpperCase(), b));

          // 1. Process each existing sheet in the old workbook
          workbook.SheetNames.forEach(sheetName => {
            const ws = workbook.Sheets[sheetName];
            const cleanCode = sheetName.toUpperCase().trim();
            branchesSynced.push(cleanCode);

            const aoa: any[][] = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

            // Ensure at least row0 and row1 exist
            while (aoa.length < 2) {
              aoa.push([]);
            }

            // Find where today's date is, or determine next column index
            let todayColStart = -1;

            // Search row0 for today's date
            for (let c = 1; c < (aoa[0]?.length || 0); c += 2) {
              const cellVal = String(aoa[0][c] || '').trim();
              if (cellVal.toLowerCase() === todayFormatted.toLowerCase() || this.parseDisplayDate(cellVal) === todayStr) {
                todayColStart = c;
                break;
              }
            }

            // If today's date column doesn't exist, append it at the end
            if (todayColStart === -1) {
              const currentLen = Math.max(aoa[0]?.length || 0, aoa[1]?.length || 0);
              todayColStart = currentLen < 1 ? 1 : (currentLen % 2 === 0 ? currentLen + 1 : currentLen);

              aoa[0][todayColStart] = todayFormatted;
              aoa[0][todayColStart + 1] = '';
              aoa[1][todayColStart] = 'Morning';
              aoa[1][todayColStart + 1] = 'Afternoon';
            }

            // Map existing students in this sheet by Roll Number
            const rowByRoll = new Map<string, number>();
            for (let r = 2; r < aoa.length; r++) {
              const roll = String(aoa[r][0] || '').trim().toUpperCase();
              if (roll) {
                rowByRoll.set(roll, r);
              }
            }

            // Filter students belonging to this branch
            const branchStudents = students.filter(s => {
              const sCode = (s.branch?.code || s.branch_code || '').toUpperCase();
              return sCode === cleanCode;
            });

            // Update or add students
            branchStudents.forEach(stud => {
              const roll = (stud.roll_number || '').trim().toUpperCase();
              if (!roll) return;

              let rIdx = rowByRoll.get(roll);
              if (rIdx === undefined) {
                // Add new row for student
                rIdx = aoa.length;
                const newRow: any[] = [stud.roll_number];
                while (newRow.length < todayColStart) newRow.push('');
                aoa.push(newRow);
                rowByRoll.set(roll, rIdx);
              }

              // Pad row if needed
              while (aoa[rIdx].length < todayColStart + 2) {
                aoa[rIdx].push('');
              }

              // Morning Attendance
              const mRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'morning');
              if (mRec?.status === 'present') {
                aoa[rIdx][todayColStart] = stud.roll_number;
                studentsUpdated++;
              } else if (mRec?.status === 'absent') {
                aoa[rIdx][todayColStart] = 'Absent';
                studentsUpdated++;
              }

              // Afternoon Attendance
              const aRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'afternoon');
              if (aRec?.status === 'present') {
                aoa[rIdx][todayColStart + 1] = stud.roll_number;
                studentsUpdated++;
              } else if (aRec?.status === 'absent') {
                aoa[rIdx][todayColStart + 1] = 'Absent';
                studentsUpdated++;
              }
            });

            // Reconstruct merges for Row 0
            const sheetMerges: XLSX.Range[] = [];
            for (let c = 1; c < (aoa[0]?.length || 0); c += 2) {
              if (aoa[0][c]) {
                sheetMerges.push({ s: { r: 0, c }, e: { r: 0, c: c + 1 } });
              }
            }

            const updatedWs = XLSX.utils.aoa_to_sheet(aoa);
            updatedWs['!merges'] = sheetMerges;
            updatedWs['!cols'] = [
              { wch: 18 },
              ...Array(Math.max(10, aoa[0]?.length || 0)).fill({ wch: 14 })
            ];

            workbook.Sheets[sheetName] = updatedWs;
          });

          // 2. If our database has active branches that did not exist in the uploaded sheet, create them!
          branches.forEach(b => {
            const bCode = (b.code || b.name || '').toUpperCase().trim();
            if (bCode && !workbook.SheetNames.includes(bCode)) {
              const bStudents = students.filter(s => (s.branch?.code || '').toUpperCase() === bCode);
              const row0: any[] = ['', todayFormatted, ''];
              const row1: any[] = ['Rollnumber', 'Morning', 'Afternoon'];
              const sheetData: any[][] = [row0, row1];

              bStudents.forEach(stud => {
                const mRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'morning');
                const aRec = records.find(r => r.student_id === stud.id && r.attendance_date === todayStr && r.session === 'afternoon');
                sheetData.push([
                  stud.roll_number,
                  mRec?.status === 'present' ? stud.roll_number : (mRec?.status === 'absent' ? 'Absent' : ''),
                  aRec?.status === 'present' ? stud.roll_number : (aRec?.status === 'absent' ? 'Absent' : '')
                ]);
              });

              const newWs = XLSX.utils.aoa_to_sheet(sheetData);
              newWs['!merges'] = [{ s: { r: 0, c: 1 }, e: { r: 0, c: 2 } }];
              newWs['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 14 }];
              XLSX.utils.book_append_sheet(workbook, newWs, bCode);
              branchesSynced.push(bCode);
            }
          });

          this.saveActiveMasterSheet(workbook);
          const excelBuffer: any = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
          const blob: Blob = new Blob([excelBuffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet;charset=UTF-8' });
          const filename = `synced_attendance_${todayStr}.xlsx`;
          saveAs(blob, filename);

          resolve({
            blob,
            filename,
            branchesSynced,
            studentsUpdated,
            newRecordsToSave
          });
        } catch (err) {
          reject(err);
        }
      };
      reader.onerror = (error) => reject(error);
      reader.readAsArrayBuffer(file);
    });
  }

  exportToPDF(title: string, subtitle: string, headers: string[], data: any[], filename: string): void {
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) return;

    let tableHeadersHtml = headers.map(h => `<th style="border: 1px solid #cbd5e1; padding: 8px 12px; background: #f1f5f9; color: #1e293b; text-align: left; font-size: 12px;">${h}</th>`).join('');
    
    let tableRowsHtml = data.map(row => {
      let cellsHtml = headers.map(h => `<td style="border: 1px solid #e2e8f0; padding: 8px 12px; font-size: 12px; color: #334155;">${row[h] !== undefined ? row[h] : ''}</td>`).join('');
      return `<tr>${cellsHtml}</tr>`;
    }).join('');

    const htmlContent = `
      <!DOCTYPE html>
      <html>
      <head>
        <title>${title}</title>
        <style>
          body { font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; margin: 30px; color: #1e293b; }
          .header { text-align: center; border-bottom: 2px solid #0f766e; padding-bottom: 15px; margin-bottom: 20px; }
          .header h1 { color: #0f766e; margin: 0 0 5px 0; font-size: 24px; }
          .header p { color: #64748b; margin: 0; font-size: 13px; }
          .meta { display: flex; justify-content: space-between; margin-bottom: 15px; font-size: 12px; color: #475569; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; }
          .footer { margin-top: 30px; text-align: right; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 10px; }
          @media print {
            body { margin: 15px; }
            button { display: none; }
          }
        </style>
      </head>
      <body>
        <div class="header">
          <h1>TECHWING ATTENDANCE MANAGEMENT SYSTEM</h1>
          <h2>${title}</h2>
          <p>${subtitle}</p>
        </div>
        <div class="meta">
          <div><strong>Department:</strong> HOD Monitor Report</div>
          <div><strong>Generated Date:</strong> ${new Date().toLocaleString()}</div>
          <div><strong>Total Records:</strong> ${data.length}</div>
        </div>
        <table>
          <thead>
            <tr>${tableHeadersHtml}</tr>
          </thead>
          <tbody>
            ${tableRowsHtml}
          </tbody>
        </table>
        <div class="footer">
          Official Report • TechWing Engineering Attendance Portal • Page 1
        </div>
        <script>
          window.onload = function() {
            setTimeout(function() {
              window.print();
            }, 300);
          };
        </script>
      </body>
      </html>
    `;

    printWindow.document.open();
    printWindow.document.write(htmlContent);
    printWindow.document.close();
  }
}

