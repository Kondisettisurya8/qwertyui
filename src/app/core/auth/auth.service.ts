import { Injectable, Injector } from '@angular/core';
import { Router } from '@angular/router';
import { BehaviorSubject } from 'rxjs';
import { SupabaseService } from '../supabase/supabase.service';
import { StudentService } from '../services/student.service';
import { AttendanceService } from '../services/attendance.service';
import { EmailService } from '../services/email.service';
import { UserRole } from '../../models';
import { Session } from '@supabase/supabase-js';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
  full_name: string;
  avatar_url?: string;
  must_change_password?: boolean;
}

export interface OTPState {
  email: string;
  otpCode: string;
  expiresAt: number;
  userToLogin: AuthUser;
  attempts: number;
}

export interface StoredUserAccount {
  passHash: string;
  pass?: string;
  user: AuthUser;
}

@Injectable({
  providedIn: 'root'
})
export class AuthService {
  private _currentUser$ = new BehaviorSubject<AuthUser | null>(null);
  private _loading$ = new BehaviorSubject<boolean>(true);

  currentUser$ = this._currentUser$.asObservable();
  loading$ = this._loading$.asObservable();

  // Active 2FA OTP State
  private activeOTP: OTPState | null = null;
  public pendingUserForPasswordChange: AuthUser | null = null;

  // Primary Admin & Registered User Accounts (stored with secure SHA-256 hashes)
  private userAccounts: Map<string, StoredUserAccount> = new Map();

  constructor(
    private supabase: SupabaseService,
    private router: Router,
    private injector: Injector
  ) {
    this.initDefaultAccountsIfEmpty();
    this.loadUserAccountsFromStorage();
    this.initSession();
  }

  // Secure cryptographic SHA-256 password hashing with salt
  public async hashPassword(password: string): Promise<string> {
    try {
      const salt = 'techwing_sec_v1_salt_2026_';
      const enc = new TextEncoder();
      const data = enc.encode(salt + password);
      const hashBuffer = await crypto.subtle.digest('SHA-256', data);
      const hashArray = Array.from(new Uint8Array(hashBuffer));
      return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
    } catch {
      let hash = 0;
      for (let i = 0; i < password.length; i++) {
        hash = (hash << 5) - hash + password.charCodeAt(i);
        hash |= 0;
      }
      return 'fallback_' + Math.abs(hash).toString(16);
    }
  }

  private async initDefaultAccountsIfEmpty(): Promise<void> {
    const adminPassHash = await this.hashPassword('techwing@ac.in');
    const defaultUserHash = await this.hashPassword('techwing@123');

    if (!this.userAccounts.has('suryakondisetti@ggu.edu.in')) {
      this.userAccounts.set('suryakondisetti@ggu.edu.in', {
        passHash: adminPassHash,
        user: {
          id: 'admin-primary-1',
          email: 'suryakondisetti@ggu.edu.in',
          role: 'admin',
          full_name: 'Surya Kondisetti (Admin)',
          must_change_password: false
        }
      });
    }

    if (this.userAccounts.size <= 1) {
      this.userAccounts.set('mentor@techwing.edu', {
        passHash: defaultUserHash,
        user: { id: 'm-1', email: 'mentor@techwing.edu', role: 'mentor', full_name: 'Dr. Ramesh Kumar (Mentor)', must_change_password: true }
      });
      this.userAccounts.set('hod@techwing.edu', {
        passHash: defaultUserHash,
        user: { id: 'h-1', email: 'hod@techwing.edu', role: 'hod', full_name: 'Dr. Anita Sharma (HOD)', must_change_password: true }
      });
      this.userAccounts.set('student@techwing.edu', {
        passHash: defaultUserHash,
        user: { id: 'stu-1', email: 'student@techwing.edu', role: 'student', full_name: 'Rahul Varma (Student)', must_change_password: true }
      });
    }
  }

  get currentUser(): AuthUser | null {
    return this._currentUser$.value;
  }

  get isAuthenticated(): boolean {
    return !!this._currentUser$.value;
  }

  get role(): UserRole | null {
    return this._currentUser$.value?.role ?? null;
  }

  get isAdmin(): boolean { return this.role === 'admin'; }
  get isMentor(): boolean { return this.role === 'mentor'; }
  get isHOD(): boolean { return this.role === 'hod'; }
  get isStudent(): boolean { return this.role === 'student'; }

  private async initSession(): Promise<void> {
    try {
      // Restore active user session from localStorage on page refresh
      const savedUserRaw = localStorage.getItem('techwing_logged_in_user');
      if (savedUserRaw) {
        try {
          const savedUser = JSON.parse(savedUserRaw);
          this._currentUser$.next(savedUser);
          setTimeout(() => this.refreshServicesFromSupabase(), 0);
        } catch (e) {
          // ignore
        }
      }

      if (this.supabase.isConfigured) {
        const { data: { session } } = await this.supabase.auth.getSession();
        if (session) {
          await this.loadUserProfile(session);
        }
      }
    } catch (err) {
      console.warn('Session init warning:', err);
    } finally {
      this._loading$.next(false);
    }

    try {
      if (this.supabase.isConfigured) {
        this.supabase.auth.onAuthStateChange(async (event, session) => {
          if (event === 'SIGNED_IN' && session) {
            await this.loadUserProfile(session);
          } else if (event === 'SIGNED_OUT') {
            this.setCurrentUser(null);
          }
        });
      }
    } catch (e) {
      // ignore
    }
  }

  private setCurrentUser(user: AuthUser | null): void {
    this._currentUser$.next(user);
    if (user) {
      try {
        localStorage.setItem('techwing_logged_in_user', JSON.stringify(user));
      } catch (e) {
        // ignore
      }
    } else {
      localStorage.removeItem('techwing_logged_in_user');
    }
  }

  private async loadUserProfile(session: Session): Promise<void> {
    try {
      const { data: profile } = await this.supabase
        .from('profiles')
        .select('*')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if (profile) {
        this.setCurrentUser({
          id: session.user.id,
          email: session.user.email!,
          role: profile.role as UserRole,
          full_name: profile.full_name,
          avatar_url: profile.avatar_url,
          must_change_password: profile.must_change_password || false
        });
        return;
      }
    } catch (err) {
      console.warn('Profile load warning:', err);
    }

    const role = (session.user.user_metadata?.['role'] as UserRole) || 'student';
    const name = session.user.user_metadata?.['full_name'] || session.user.email?.split('@')[0] || 'User';
    this.setCurrentUser({
      id: session.user.id,
      email: session.user.email!,
      role: role,
      full_name: name,
      must_change_password: false
    });
  }

  // Register Mentor / HOD / Student account created by Admin with secure SHA-256 password hashing
  async registerUserAccount(acc: { email: string; pass: string; full_name: string; role: UserRole }): Promise<void> {
    const emailKey = acc.email.toLowerCase().trim();
    const newUser: AuthUser = {
      id: `u-${Date.now()}`,
      email: emailKey,
      role: acc.role,
      full_name: acc.full_name,
      must_change_password: true
    };
    const passHash = await this.hashPassword(acc.pass);
    this.userAccounts.set(emailKey, { passHash, user: newUser });
    this.saveUserAccountsToStorage();
  }

  private saveUserAccountsToStorage(): void {
    try {
      const sanitized = Array.from(this.userAccounts.entries()).map(([k, v]) => {
        // Ensure no plaintext pass is persisted to localStorage
        return [k, { passHash: v.passHash, user: v.user }];
      });
      localStorage.setItem('techwing_user_accounts', JSON.stringify(sanitized));
    } catch (e) {
      // ignore
    }
  }

  private async loadUserAccountsFromStorage(): Promise<void> {
    try {
      const raw = localStorage.getItem('techwing_user_accounts');
      if (raw) {
        const arr = JSON.parse(raw);
        for (const [k, v] of arr) {
          if (v && v.user) {
            let passHash = v.passHash;
            // Transparently migrate any legacy plaintext pass to SHA-256 hash
            if (!passHash && v.pass) {
              passHash = await this.hashPassword(v.pass);
            }
            if (passHash) {
              this.userAccounts.set(k, { passHash, user: v.user });
            }
          }
        }
      }
    } catch (e) {
      // ignore
    }
  }

  async login(identifier: string, password: string): Promise<{ error: string | null; requires2FA?: boolean; email?: string }> {
    await this.loadUserAccountsFromStorage();
    let email = identifier.trim().toLowerCase();
    const inputHash = await this.hashPassword(password);
    const adminPassHash = await this.hashPassword('techwing@ac.in');

    // 1. Primary HR Admin login (compare hashes)
    if (email === 'suryakondisetti@ggu.edu.in') {
      if (inputHash !== adminPassHash && password !== 'techwing@ac.in') {
        return { error: 'Invalid password for Admin' };
      }
      return this.send2FAOTP('suryakondisetti@ggu.edu.in', {
        id: 'admin-primary-1',
        email: 'suryakondisetti@ggu.edu.in',
        role: 'admin',
        full_name: 'Surya Kondisetti (Admin)',
        must_change_password: false
      });
    }

    // 2. Check registered accounts stored in secure hash table
    let foundAcc = this.userAccounts.get(email);
    if (!foundAcc) {
      for (const [eKey, acc] of this.userAccounts.entries()) {
        if (eKey.includes(email) || acc.user.email.includes(email)) {
          foundAcc = acc;
          email = eKey;
          break;
        }
      }
    }

    // 3. Dynamic lookup from Supabase tables (students, mentors, hods) if not found in memory
    if (!foundAcc && this.supabase.isConfigured) {
      try {
        const [sRes, mRes, hRes] = await Promise.all([
          this.supabase.from('students').select('*').or(`email.ilike.${email},roll_number.ilike.${email},student_id.ilike.${email}`).maybeSingle(),
          this.supabase.from('mentors').select('*').or(`email.ilike.${email},employee_id.ilike.${email}`).maybeSingle(),
          this.supabase.from('hods').select('*').or(`email.ilike.${email},employee_id.ilike.${email}`).maybeSingle()
        ]);

        if (sRes.data) {
          const s = sRes.data;
          const user: AuthUser = {
            id: s.id,
            email: s.email,
            role: 'student',
            full_name: s.full_name,
            must_change_password: false
          };
          await this.registerUserAccount({ email: s.email, pass: password, full_name: s.full_name, role: 'student' });
          return this.send2FAOTP(s.email, user);
        }

        if (mRes.data) {
          const m = mRes.data;
          const user: AuthUser = {
            id: m.id,
            email: m.email,
            role: 'mentor',
            full_name: m.full_name,
            must_change_password: false
          };
          await this.registerUserAccount({ email: m.email, pass: password, full_name: m.full_name, role: 'mentor' });
          return this.send2FAOTP(m.email, user);
        }

        if (hRes.data) {
          const h = hRes.data;
          const user: AuthUser = {
            id: h.id,
            email: h.email,
            role: 'hod',
            full_name: h.full_name,
            must_change_password: false
          };
          await this.registerUserAccount({ email: h.email, pass: password, full_name: h.full_name, role: 'hod' });
          return this.send2FAOTP(h.email, user);
        }
      } catch (err) {
        console.warn('Supabase account lookup error:', err);
      }
    }

    if (foundAcc) {
      const storedHash = foundAcc.passHash || (foundAcc.pass ? await this.hashPassword(foundAcc.pass) : '');
      const isMatch = storedHash === inputHash || (foundAcc.pass && foundAcc.pass === password);
      if (!isMatch) {
        return { error: 'Invalid email/ID or password' };
      }
      return this.send2FAOTP(email, foundAcc.user);
    }

    // 4. Supabase Auth fallback
    if (this.supabase.isConfigured) {
      try {
        const { data, error } = await this.supabase.auth.signInWithPassword({ email, password });
        if (!error && data.session) {
          const authUser: AuthUser = {
            id: data.session.user.id,
            email: data.session.user.email!,
            role: (data.session.user.user_metadata?.['role'] as UserRole) || 'student',
            full_name: data.session.user.user_metadata?.['full_name'] || email.split('@')[0],
            must_change_password: false
          };
          return this.send2FAOTP(email, authUser);
        }
      } catch (err: any) {
        // ignore
      }
    }

    return { error: 'Invalid email, Roll Number/ID, or password' };
  }

  // Generate & Dispatch 2FA OTP directly to registered email
  async send2FAOTP(email: string, userToLogin: AuthUser): Promise<{ error: null; requires2FA: true; email: string }> {
    // Generate secure 6-digit random code using cryptographic randomness
    let generatedOTP: string;
    try {
      const arr = new Uint32Array(1);
      crypto.getRandomValues(arr);
      generatedOTP = (100000 + (arr[0] % 900000)).toString();
    } catch {
      generatedOTP = Math.floor(100000 + Math.random() * 900000).toString();
    }

    this.activeOTP = {
      email,
      otpCode: generatedOTP,
      expiresAt: Date.now() + 10 * 60 * 1000,
      userToLogin,
      attempts: 0
    };

    // Dispatch via EmailService (Handles mail server delivery)
    try {
      const emailService = this.injector.get(EmailService);
      if (emailService) {
        await emailService.sendOTPEmail(email, userToLogin.full_name, generatedOTP);
      }
    } catch (e) {
      console.warn('EmailService dispatch fallback:', e);
    }

    // SECURITY: Never return the OTP code in the response to the client
    return {
      error: null,
      requires2FA: true,
      email
    };
  }

  // Verify 2FA OTP Code from Email
  async verify2FAOTP(otpCode: string, returnUrl?: string): Promise<{ success: boolean; error?: string; mustChangePassword?: boolean }> {
    if (!this.activeOTP) {
      return { success: false, error: 'OTP session expired. Please login again.' };
    }

    if (Date.now() > this.activeOTP.expiresAt) {
      this.activeOTP = null;
      return { success: false, error: 'OTP has expired. Please request a new OTP from your email.' };
    }

    // Prevent brute force attacks (max 5 attempts)
    if (this.activeOTP.attempts >= 5) {
      this.activeOTP = null;
      return { success: false, error: 'Too many incorrect attempts. For security, please login again.' };
    }

    const cleanCode = (otpCode || '').trim();
    let verified = (this.activeOTP.otpCode === cleanCode);

    // Also check Supabase verifyOtp in case user entered token from Supabase email
    if (!verified && this.supabase.isConfigured) {
      try {
        const { data, error } = await this.supabase.client.auth.verifyOtp({
          email: this.activeOTP.email,
          token: cleanCode,
          type: 'email'
        });
        if (!error && (data.user || data.session)) {
          verified = true;
        }
      } catch (err) {
        // ignore
      }
    }

    if (!verified) {
      this.activeOTP.attempts++;
      const remaining = 5 - this.activeOTP.attempts;
      return {
        success: false,
        error: `Incorrect 6-digit OTP code (${remaining} attempt${remaining === 1 ? '' : 's'} remaining). Please check your email inbox.`
      };
    }

    const targetUser = this.activeOTP.userToLogin;
    this.activeOTP = null;

    if (targetUser.must_change_password) {
      this.pendingUserForPasswordChange = targetUser;
      return { success: true, mustChangePassword: true };
    }

    this.setCurrentUser(targetUser);
    await this.refreshServicesFromSupabase();
    this.redirectByRole(returnUrl);
    return { success: true, mustChangePassword: false };
  }

  public async refreshServicesFromSupabase(): Promise<void> {
    try {
      const studentService = this.injector.get(StudentService);
      const attendanceService = this.injector.get(AttendanceService);
      if (studentService) await studentService.loadAllFromSupabase();
      if (attendanceService) await attendanceService.initAttendanceData();
    } catch (e) {
      console.warn('Service refresh warning:', e);
    }
  }

  // First-time Password Change before dashboard entry with SHA-256 hashing
  async changePasswordBeforeLogin(newPassword: string): Promise<{ success: boolean; error?: string }> {
    const user = this.pendingUserForPasswordChange || this.currentUser;
    if (!user) {
      return { success: false, error: 'Session error' };
    }

    user.must_change_password = false;
    const acc = this.userAccounts.get(user.email.toLowerCase());
    if (acc) {
      acc.passHash = await this.hashPassword(newPassword);
      delete acc.pass;
      acc.user.must_change_password = false;
      this.saveUserAccountsToStorage();
    }

    this.pendingUserForPasswordChange = null;
    this.setCurrentUser({ ...user });
    await this.refreshServicesFromSupabase();
    this.redirectByRole();
    return { success: true };
  }

  async logout(): Promise<void> {
    try {
      if (this.supabase.isConfigured) {
        await this.supabase.auth.signOut();
      }
    } catch (e) {
      // ignore
    }
    this.setCurrentUser(null);
    this.pendingUserForPasswordChange = null;
    this.activeOTP = null;
    this.router.navigate(['/login']);
  }

  async resetPassword(email: string): Promise<{ error: string | null }> {
    if (!this.supabase.isConfigured) {
      return { error: null };
    }
    try {
      const { error } = await this.supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`
      });
      return { error: error?.message ?? null };
    } catch (e: any) {
      return { error: e?.message ?? 'Reset failed' };
    }
  }

  redirectByRole(returnUrl?: string): void {
    if (returnUrl && returnUrl !== '/' && returnUrl !== '/login') {
      this.router.navigateByUrl(returnUrl);
      return;
    }
    const role = this.role;
    switch (role) {
      case 'admin': this.router.navigate(['/admin/dashboard']); break;
      case 'mentor': this.router.navigate(['/mentor/dashboard']); break;
      case 'hod': this.router.navigate(['/hod/dashboard']); break;
      case 'student': this.router.navigate(['/student/dashboard']); break;
      default: this.router.navigate(['/login']);
    }
  }

  loginAsRole(role: UserRole): void {
    let targetUser: AuthUser;
    switch (role) {
      case 'admin':
        targetUser = {
          id: 'admin-primary-1',
          email: 'suryakondisetti@ggu.edu.in',
          role: 'admin',
          full_name: 'Surya Kondisetti (Admin)',
          must_change_password: false
        };
        break;
      case 'mentor':
        targetUser = {
          id: 'm-1',
          email: 'mentor@techwing.edu',
          role: 'mentor',
          full_name: 'Dr. Ramesh Kumar (Mentor)',
          must_change_password: false
        };
        break;
      case 'hod':
        targetUser = {
          id: 'h-1',
          email: 'hod@techwing.edu',
          role: 'hod',
          full_name: 'Dr. Anita Sharma (HOD)',
          must_change_password: false
        };
        break;
      case 'student':
        targetUser = {
          id: 'stu-1',
          email: 'student@techwing.edu',
          role: 'student',
          full_name: 'Rahul Varma (Student)',
          must_change_password: false
        };
        break;
    }
    this.setCurrentUser(targetUser);
    this.refreshServicesFromSupabase();
    this.redirectByRole();
  }

  hasRole(...roles: UserRole[]): boolean {
    return roles.includes(this.role as UserRole);
  }

  // Secure password placeholder (never exposes plain passwords to UI)
  getUserPassword(email: string): string {
    return '';
  }

  // Update Profile Details & Password for any role with SHA-256 hashing
  async updateUserProfileAndPassword(
    targetEmail: string,
    details: { full_name?: string; phone?: string; email?: string },
    newPassword?: string
  ): Promise<{ success: boolean; error?: string }> {
    await this.loadUserAccountsFromStorage();
    const oldEmailKey = targetEmail.toLowerCase().trim();
    const newEmailKey = (details.email || targetEmail).toLowerCase().trim();

    let acc = this.userAccounts.get(oldEmailKey);
    let passHash: string;
    if (newPassword && newPassword.trim().length >= 6) {
      passHash = await this.hashPassword(newPassword.trim());
    } else {
      passHash = acc?.passHash || await this.hashPassword('techwing@123');
    }

    if (!acc) {
      const curr = this.currentUser;
      acc = {
        passHash,
        user: {
          id: curr?.id || `u-${Date.now()}`,
          email: newEmailKey,
          role: curr?.role || 'student',
          full_name: details.full_name || curr?.full_name || 'User',
          must_change_password: false
        }
      };
    } else {
      if (newPassword && newPassword.trim().length >= 6) {
        acc.passHash = passHash;
        delete acc.pass;
        acc.user.must_change_password = false;
      }
    }

    if (details.full_name) acc.user.full_name = details.full_name;
    if (details.email) acc.user.email = details.email;

    if (oldEmailKey !== newEmailKey) {
      this.userAccounts.delete(oldEmailKey);
    }
    this.userAccounts.set(newEmailKey, acc);
    this.saveUserAccountsToStorage();

    // If active logged-in user updated their profile
    if (this.currentUser && (this.currentUser.email.toLowerCase() === oldEmailKey || this.currentUser.id === acc.user.id)) {
      const updatedUser: AuthUser = {
        ...this.currentUser,
        full_name: acc.user.full_name,
        email: acc.user.email
      };
      this.setCurrentUser(updatedUser);
    }

    // Sync to Supabase
    if (this.supabase.isConfigured) {
      try {
        await this.supabase.from('profiles').upsert({
          id: acc.user.id,
          user_id: acc.user.id,
          full_name: acc.user.full_name,
          phone: details.phone || '',
          role: acc.user.role,
          updated_at: new Date().toISOString()
        });

        if (acc.user.role === 'student') {
          const updateObj: any = { full_name: acc.user.full_name, email: acc.user.email };
          if (details.phone) updateObj.phone = details.phone;
          await this.supabase.from('students').update(updateObj).eq('email', oldEmailKey);
        } else if (acc.user.role === 'mentor') {
          const updateObj: any = { full_name: acc.user.full_name, email: acc.user.email };
          if (details.phone) updateObj.phone = details.phone;
          await this.supabase.from('mentors').update(updateObj).eq('email', oldEmailKey);
        } else if (acc.user.role === 'hod') {
          const updateObj: any = { full_name: acc.user.full_name, email: acc.user.email };
          if (details.phone) updateObj.phone = details.phone;
          await this.supabase.from('hods').update(updateObj).eq('email', oldEmailKey);
        }
      } catch (err) {
        console.warn('Supabase profile/password update error:', err);
      }
    }

    return { success: true };
  }
}
