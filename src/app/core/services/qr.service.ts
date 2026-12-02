import { Injectable } from '@angular/core';
import * as QRCode from 'qrcode';
import * as JSZipModule from 'jszip';
const JSZip: any = (JSZipModule as any).default || JSZipModule;
import { saveAs } from 'file-saver';
import { Student, QRDesignTemplate } from '../../models';

export const ADMIN_QR_SECRET_PREFIX = 'TWSEC-OFFICIAL-2026';

export function formatAdminSecretQRToken(student: Student): string {
  const token = student.qr_code?.token || student.student_id || `token-${student.id}`;
  const roll = student.roll_number || 'STUDENT';
  return `${ADMIN_QR_SECRET_PREFIX}::${token}::${roll}`;
}

/** Returns true when a student belongs to the DevGrid programme */
export function isDevGrid(student: Student): boolean {
  const name = (student.combo_name || '').toLowerCase().replace(/\s+/g, '');
  return name.includes('devgrid') || name.includes('dev-grid');
}

@Injectable({
  providedIn: 'root'
})
export class QrService {
  private defaultTemplate: QRDesignTemplate = {
    id: 'tmpl-skillsync',
    name: 'Skill Sync GGU TechWing Card',
    background_color: '#0A0E17',
    text_color: '#FFFFFF',
    qr_position: { x: 70, y: 215, width: 260, height: 260 },
    fields: {
      show_name: true,
      show_roll_number: true,
      show_branch: true,
      show_batch: true,
      show_combo_name: true,
      show_year: true,
      show_college_name: true,
      show_photo: false
    },
    font_size: 14,
    is_default: true,
    created_at: new Date().toISOString()
  };

  constructor() {}

  getDefaultTemplate(): QRDesignTemplate {
    return { ...this.defaultTemplate };
  }

  async generateQRDataUrl(text: string): Promise<string> {
    try {
      return await QRCode.toDataURL(text, {
        errorCorrectionLevel: 'H',
        margin: 1,
        width: 400,
        color: {
          dark: '#0A0E17',
          light: '#FFFFFF'
        }
      });
    } catch (err) {
      console.error('QR generation error:', err);
      return '';
    }
  }

  private loadImage(src: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  /** Dispatch to the correct renderer based on the student's programme */
  async renderStudentQRCard(student: Student, template: QRDesignTemplate = this.defaultTemplate): Promise<string> {
    if (isDevGrid(student)) {
      return this.renderDevGridCard(student);
    }
    return this.renderSkillSyncCard(student, template);
  }

  // ─────────────────────────────────────────────────────────────────────────
  // SKILLSYNC CARD  (existing design – unchanged)
  // ─────────────────────────────────────────────────────────────────────────
  private async renderSkillSyncCard(student: Student, template: QRDesignTemplate = this.defaultTemplate): Promise<string> {
    const canvas = document.createElement('canvas');

    // Load custom template background image (assets/qr_template.png or assets/image%20copy.png)
    let bgImg: HTMLImageElement | null = null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const sources = [
      `${origin}/assets/qr_template.png`,
      '/assets/qr_template.png',
      `${origin}/assets/image%20copy.png`,
      '/assets/image%20copy.png',
      'assets/qr_template.png'
    ];

    for (const src of sources) {
      const img = await this.loadImage(src);
      if (img && img.naturalWidth > 0) {
        bgImg = img;
        break;
      }
    }

    if (bgImg) {
      canvas.width = bgImg.naturalWidth || 1121;
      canvas.height = bgImg.naturalHeight || 1403;
    } else {
      canvas.width = 1121;
      canvas.height = 1403;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    const W = canvas.width;
    const H = canvas.height;

    const scaleX = W / 1121;
    const scaleY = H / 1403;

    // Draw Template Background Layer
    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, W, H);
    } else {
      // 1. SPACE BACKDROP (DARK COSMIC GRADIENT + ORANGE EARTH GLOW)
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, '#04070F');
      bgGrad.addColorStop(0.5, '#0B1220');
      bgGrad.addColorStop(1, '#1A0C06');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Bottom Orange Earth Glow
      const glowGrad = ctx.createRadialGradient(
        W / 2, H + 100, 100,
        W / 2, H + 100, 700
      );
      glowGrad.addColorStop(0, 'rgba(255, 102, 0, 0.65)');
      glowGrad.addColorStop(0.5, 'rgba(226, 102, 26, 0.3)');
      glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = glowGrad;
      ctx.fillRect(0, 0, W, H);

      // Top GGU & TECHWING Branding
      ctx.textAlign = 'left';
      ctx.fillStyle = '#E51B24';
      ctx.font = '900 48px Outfit, sans-serif';
      ctx.fillText('GGU', 90, 90);

      ctx.fillStyle = '#A0AEC0';
      ctx.font = '500 16px Inter, sans-serif';
      ctx.fillText('Godavari Global University', 90, 115);

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(480, 50);
      ctx.lineTo(480, 120);
      ctx.stroke();

      ctx.strokeStyle = '#FFD329';
      ctx.lineWidth = 4;
      ctx.strokeRect(520, 55, 260, 60);

      ctx.fillStyle = '#E2661A';
      ctx.font = '900 32px Outfit, sans-serif';
      ctx.fillText('TECHWING', 540, 98);

      // Glass Card Container
      const cardX = 90;
      const cardY = 170;
      const cardW = 941;
      const cardH = 1160;
      const cardR = 50;

      ctx.save();
      const glassGrad = ctx.createLinearGradient(cardX, cardY, cardX, cardY + cardH);
      glassGrad.addColorStop(0, 'rgba(20, 38, 65, 0.85)');
      glassGrad.addColorStop(0.4, 'rgba(12, 22, 38, 0.9)');
      glassGrad.addColorStop(1, 'rgba(26, 16, 12, 0.95)');

      this.roundRect(ctx, cardX, cardY, cardW, cardH, cardR);
      ctx.fillStyle = glassGrad;
      ctx.fill();

      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0, 229, 255, 0.5)';
      ctx.stroke();
      ctx.restore();

      // Skill Sync Logo
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 48px Outfit, sans-serif';
      ctx.fillText('Skill', 240, 255);

      ctx.fillStyle = '#00E5FF';
      ctx.font = '800 48px Outfit, sans-serif';
      ctx.fillText('Sync', 240, 305);
    }

    // Dynamic Trainee Information
    const rollNo = student.roll_number || '241UAI0070';
    const branchCode = student.branch?.code || 'CSM';
    const comboName = student.combo_name || 'AWS + AGENTIC-AI';
    const batchName = student.batch?.name || 'Batch 01';

    // 1. Roll Number & Branch (Top-Right of Glass Card)
    if (template.fields.show_roll_number || template.fields.show_branch) {
      ctx.save();
      ctx.textAlign = 'right';

      if (template.fields.show_roll_number) {
        ctx.fillStyle = template.text_color || '#FFFFFF';
        ctx.font = `800 ${Math.round(48 * scaleX)}px Outfit, sans-serif`;
        ctx.fillText(rollNo, W - Math.round(220 * scaleX), Math.round(285 * scaleY));
      }

      if (template.fields.show_branch) {
        ctx.fillStyle = '#00E5FF';
        ctx.font = `700 ${Math.round(36 * scaleX)}px Outfit, sans-serif`;
        ctx.fillText(branchCode, W - Math.round(220 * scaleX), Math.round(345 * scaleY));
      }

      ctx.restore();
    }

    // 2. Combo Course Name (Center Title above QR box)
    if (template.fields.show_combo_name) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = template.text_color || '#FFFFFF';
      ctx.font = `800 ${Math.round(44 * scaleX)}px Outfit, sans-serif`;
      ctx.fillText(comboName.toUpperCase(), W / 2, Math.round(455 * scaleY));
      ctx.restore();
    }

    // 3. Unique Trainee QR Code (Centered in Crop Box)
    const qrSize = Math.round(570 * scaleX);
    const qrX = Math.round((W - qrSize) / 2);
    const qrY = Math.round(525 * scaleY);

    const qrTokenPayload = formatAdminSecretQRToken(student);
    const qrDataUrl = await this.generateQRDataUrl(qrTokenPayload);

    if (qrDataUrl) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, qrX, qrY, qrSize, qrSize);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = qrDataUrl;
      });
    }

    // 4. Trainee Full Name & Batch (Bottom of Card)
    if (template.fields.show_name || template.fields.show_batch) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = template.text_color || '#FFFFFF';
      ctx.font = `700 ${Math.round(34 * scaleX)}px Inter, sans-serif`;

      let bottomText = '';
      if (template.fields.show_name && template.fields.show_batch) {
        bottomText = `${student.full_name} • ${batchName}`;
      } else if (template.fields.show_name) {
        bottomText = student.full_name;
      } else if (template.fields.show_batch) {
        bottomText = batchName;
      }

      ctx.fillText(bottomText, W / 2, Math.round(1205 * scaleY));
      ctx.restore();
    }

    return canvas.toDataURL('image/png');
  }

  // ─────────────────────────────────────────────────────────────────────────
  // DEVGRID CARD  (new dark-space design — blue layers logo + orange border)
  // ─────────────────────────────────────────────────────────────────────────
  private async renderDevGridCard(student: Student): Promise<string> {
    const W = 1121;
    const H = 1403;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return '';

    // Try loading DevGrid background asset — 'image copy 2.png' is the primary source
    let bgImg: HTMLImageElement | null = null;
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const devGridSources = [
      `${origin}/assets/image%20copy%202.png`,
      '/assets/image%20copy%202.png',
      `${origin}/assets/image copy 2.png`,
      '/assets/image copy 2.png',
      `${origin}/assets/devgrid_template.png`,
      '/assets/devgrid_template.png',
      'assets/devgrid_template.png'
    ];
    for (const src of devGridSources) {
      const img = await this.loadImage(src);
      if (img && img.naturalWidth > 0) { bgImg = img; break; }
    }

    if (bgImg) {
      ctx.drawImage(bgImg, 0, 0, W, H);
    } else {
      // Procedural dark-space background
      const spaceBg = ctx.createLinearGradient(0, 0, 0, H);
      spaceBg.addColorStop(0, '#010810');
      spaceBg.addColorStop(0.45, '#041128');
      spaceBg.addColorStop(1, '#0E0500');
      ctx.fillStyle = spaceBg;
      ctx.fillRect(0, 0, W, H);

      // Star dust
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      [[120,40],[340,80],[580,25],[820,65],[1050,30],
       [200,160],[450,130],[750,175],[980,140],
       [60,250],[310,220],[620,270],[890,200],[1080,260]].forEach(([sx, sy]) => {
        ctx.beginPath(); ctx.arc(sx, sy, 1.5, 0, Math.PI * 2); ctx.fill();
      });

      // Earth glow (bottom)
      const earthGrad = ctx.createRadialGradient(W/2, H+250, 60, W/2, H+250, 800);
      earthGrad.addColorStop(0, 'rgba(255, 140, 30, 0.75)');
      earthGrad.addColorStop(0.4, 'rgba(220, 90, 10, 0.45)');
      earthGrad.addColorStop(0.75, 'rgba(180, 50, 0, 0.15)');
      earthGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = earthGrad;
      ctx.fillRect(0, H * 0.55, W, H * 0.45);

      // Top Header: GGU
      ctx.textAlign = 'left';
      ctx.fillStyle = '#CC1A1A';
      ctx.font = '900 52px Outfit, sans-serif';
      ctx.fillText('GGU', 70, 88);

      ctx.fillStyle = '#94A3B8';
      ctx.font = '400 17px Inter, sans-serif';
      ctx.fillText('Godavari Global University', 70, 114);

      // Separator
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(490, 48); ctx.lineTo(490, 122); ctx.stroke();

      // TECHWING box
      ctx.strokeStyle = '#E2A51A';
      ctx.lineWidth = 4;
      ctx.strokeRect(518, 52, 270, 64);
      ctx.fillStyle = '#E2661A';
      ctx.font = '900 34px Outfit, sans-serif';
      ctx.fillText('TECHWING', 536, 97);

      // Glass Card
      const cX = 70, cY = 155, cW = 981, cH = 1185, cR = 55;

      // Blue atmospheric glow
      const cardGlow = ctx.createRadialGradient(W/2, cY + cH*0.35, 80, W/2, cY + cH*0.35, 600);
      cardGlow.addColorStop(0, 'rgba(30, 100, 255, 0.18)');
      cardGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = cardGlow;
      ctx.fillRect(cX - 40, cY - 40, cW + 80, cH * 0.7);

      // Card fill
      ctx.save();
      const cardFill = ctx.createLinearGradient(cX, cY, cX, cY + cH);
      cardFill.addColorStop(0, 'rgba(8, 20, 55, 0.90)');
      cardFill.addColorStop(0.5, 'rgba(4, 12, 32, 0.93)');
      cardFill.addColorStop(1, 'rgba(18, 8, 3, 0.96)');
      this.roundRect(ctx, cX, cY, cW, cH, cR);
      ctx.fillStyle = cardFill;
      ctx.fill();

      // Orange glowing border
      ctx.lineWidth = 7;
      const borderGrad = ctx.createLinearGradient(cX, cY, cX + cW, cY + cH);
      borderGrad.addColorStop(0, 'rgba(255,180,30,0.7)');
      borderGrad.addColorStop(0.35, 'rgba(255,110,0,0.95)');
      borderGrad.addColorStop(0.65, 'rgba(255,110,0,0.95)');
      borderGrad.addColorStop(1, 'rgba(255,180,30,0.7)');
      ctx.strokeStyle = borderGrad;
      ctx.stroke();

      // Inner blue rim
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(80,160,255,0.35)';
      this.roundRect(ctx, cX + 8, cY + 8, cW - 16, cH - 16, cR - 5);
      ctx.stroke();
      ctx.restore();

      // DEV GRID Logo (top-left of card)
      const logoX = 120;
      const logoY = 210;

      // Stacked blue square layers
      [
        { y: logoY,      color: '#1D4ED8' },
        { y: logoY + 22, color: '#2563EB' },
        { y: logoY + 44, color: '#60A5FA' }
      ].forEach(({ y, color }) => {
        ctx.fillStyle = color;
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(logoX + 10, y);
        ctx.lineTo(logoX + 68, y);
        ctx.lineTo(logoX + 58, y + 18);
        ctx.lineTo(logoX,      y + 18);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      });

      // DEV GRID text
      ctx.textAlign = 'left';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '900 44px Outfit, sans-serif';
      ctx.fillText('DEV', 208, logoY + 32);
      ctx.fillStyle = '#60A5FA';
      ctx.font = '900 44px Outfit, sans-serif';
      ctx.fillText('GRID', 208, logoY + 80);
    }

    // Dynamic student data
    const rollNo     = student.roll_number || '';
    const branchCode = student.branch?.code || '';
    const batchName  = student.batch?.name || 'Batch 01';
    const comboName  = (student.combo_name || 'DEV GRID').toUpperCase();

    // Roll No + Branch (top-right of glass card)
    ctx.save();
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 46px Outfit, sans-serif';
    ctx.fillText(rollNo, W - 200, 280);
    ctx.fillStyle = '#60A5FA';
    ctx.font = '700 34px Outfit, sans-serif';
    ctx.fillText(branchCode, W - 200, 340);
    ctx.restore();

    // Combo course label (centered above QR)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 40px Outfit, sans-serif';
    ctx.fillText(comboName, W / 2, 455);
    ctx.restore();

    // Trainee QR Code (centered in glass card)
    const qrSize = 560;
    const qrX = Math.round((W - qrSize) / 2);
    const qrY = 525;

    let qrDataUrl = '';
    try {
      qrDataUrl = await QRCode.toDataURL(formatAdminSecretQRToken(student), {
        errorCorrectionLevel: 'H',
        margin: 2,
        width: 420,
        color: { dark: '#0A1628', light: '#FFFFFF' }
      });
    } catch { qrDataUrl = ''; }

    if (qrDataUrl) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => { ctx.drawImage(img, qrX, qrY, qrSize, qrSize); resolve(); };
        img.onerror = () => resolve();
        img.src = qrDataUrl;
      });
    }

    // Name + Batch (centered below QR)
    ctx.save();
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 34px Inter, sans-serif';
    ctx.fillText(`${student.full_name} • ${batchName}`, W / 2, 1205);
    ctx.restore();

    // Footer note only when using procedural fallback
    if (!bgImg) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
      ctx.font = '400 20px Inter, sans-serif';
      ctx.fillText('Godavari Global University • TechWing DevGrid Programme', W / 2, 1315);
      ctx.restore();
    }

    return canvas.toDataURL('image/png');
  }

  private roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  async downloadSingleStudentCard(student: Student, template?: QRDesignTemplate): Promise<void> {
    const dataUrl = await this.renderStudentQRCard(student, template);
    if (dataUrl) {
      const prog = isDevGrid(student) ? 'DevGrid' : 'SkillSync';
      saveAs(dataUrl, `${student.roll_number}_${student.full_name.replace(/\s+/g, '_')}_${prog}_Pass.png`);
    }
  }

  async downloadBatchQRZip(students: Student[], batchName: string = 'Batch'): Promise<void> {
    const zip = new JSZip();
    const folder = zip.folder(batchName.replace(/\s+/g, '_')) || zip;

    for (const stud of students) {
      const dataUrl = await this.renderStudentQRCard(stud);
      const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
      const prog = isDevGrid(stud) ? 'DevGrid' : 'SkillSync';
      folder.file(`${stud.roll_number}_${stud.full_name.replace(/\s+/g, '_')}_${prog}.png`, base64Data, { base64: true });
    }

    const content = await zip.generateAsync({ type: 'blob' });
    saveAs(content, `TechWing_QR_Codes_${batchName.replace(/\s+/g, '_')}.zip`);
  }
}
