import { Injectable } from '@angular/core';
import {
  CanActivate, CanActivateChild, CanLoad,
  ActivatedRouteSnapshot, RouterStateSnapshot,
  Route, Router
} from '@angular/router';
import { Observable } from 'rxjs';
import { map, filter, take } from 'rxjs/operators';
import { AuthService } from '../auth/auth.service';
import { ToastService } from '../services/toast.service';

@Injectable({ providedIn: 'root' })
export class AuthGuard implements CanActivate, CanActivateChild, CanLoad {
  constructor(
    private auth: AuthService,
    private router: Router,
    private toast: ToastService
  ) {}

  canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean> {
    return this.checkAuth(state.url);
  }

  canActivateChild(childRoute: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean> {
    return this.checkAuth(state.url);
  }

  canLoad(route: Route): Observable<boolean> {
    return this.checkAuth('/' + (route.path ?? ''));
  }

  private checkAuth(url: string): Observable<boolean> {
    return this.auth.loading$.pipe(
      filter(loading => !loading),
      take(1),
      map(() => {
        if (this.auth.isAuthenticated) {
          return true;
        }
        this.toast.error(
          'Invalid Operation',
          'Unauthorized access! You must be logged in to access this page.'
        );
        this.router.navigate(['/login'], { queryParams: { returnUrl: url } });
        return false;
      })
    );
  }
}

@Injectable({ providedIn: 'root' })
export class RoleGuard implements CanActivate, CanActivateChild {
  constructor(
    private auth: AuthService,
    private router: Router,
    private toast: ToastService
  ) {}

  canActivate(route: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean> {
    return this.checkRole(route, state.url);
  }

  canActivateChild(childRoute: ActivatedRouteSnapshot, state: RouterStateSnapshot): Observable<boolean> {
    return this.checkRole(childRoute, state.url);
  }

  private checkRole(route: ActivatedRouteSnapshot, url: string): Observable<boolean> {
    const allowedRoles = (route.data?.['roles'] as string[]) ?? [];
    const roleName = route.data?.['roleName'] || 'requested';

    return this.auth.loading$.pipe(
      filter(loading => !loading),
      take(1),
      map(() => {
        if (!this.auth.isAuthenticated) {
          this.toast.error(
            'Invalid Operation',
            'Unauthorized access! You must be logged in to view this portal.'
          );
          this.router.navigate(['/login'], { queryParams: { returnUrl: url } });
          return false;
        }

        if (allowedRoles.length && !allowedRoles.includes(this.auth.role!)) {
          this.toast.error(
            'Invalid Operation',
            `Access restricted! Your account does not have permission for the ${roleName} portal.`
          );
          this.auth.redirectByRole();
          return false;
        }

        return true;
      })
    );
  }
}

@Injectable({ providedIn: 'root' })
export class GuestGuard implements CanActivate {
  constructor(private auth: AuthService, private router: Router) {}

  canActivate(): Observable<boolean> {
    return this.auth.loading$.pipe(
      filter(loading => !loading),
      take(1),
      map(() => {
        if (this.auth.isAuthenticated) {
          this.auth.redirectByRole();
          return false;
        }
        return true;
      })
    );
  }
}

@Injectable({ providedIn: 'root' })
export class WildcardGuard implements CanActivate {
  constructor(
    private auth: AuthService,
    private router: Router,
    private toast: ToastService
  ) {}

  canActivate(): Observable<boolean> {
    return this.auth.loading$.pipe(
      filter(loading => !loading),
      take(1),
      map(() => {
        if (!this.auth.isAuthenticated) {
          this.toast.error(
            'Invalid Operation',
            'Invalid URL or unauthorized access! Please log in first.'
          );
          this.router.navigate(['/login']);
          return false;
        } else {
          this.toast.warning(
            'Invalid Operation',
            'The requested page does not exist.'
          );
          this.auth.redirectByRole();
          return false;
        }
      })
    );
  }
}
