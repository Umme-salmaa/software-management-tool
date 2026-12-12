import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

const SESSION_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export type GlobalRole = 'admin' | 'pm' | 'member';
export type ProjectRole = 'manager' | 'developer' | 'designer' | 'qa' | 'viewer';

export interface AuthUser {
  id: number;
  full_name: string;
  email: string;
  role: GlobalRole;
  job_title: string;
  weekly_capacity_hours: number;
  is_active: number;
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  if (!salt || !originalHex) return false;
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const original = Buffer.from(originalHex, 'hex');
    if (derived.length !== original.length) return false;
    return crypto.timingSafeEqual(derived, original);
  } catch {
    return false;
  }
}

export function signAuthToken(userId: number, role: GlobalRole): string {
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      role,
      exp: Date.now() + TOKEN_TTL_MS,
      nonce: crypto.randomBytes(8).toString('hex'),
    })
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAuthToken(token: string): { uid: number; role: GlobalRole } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid: number;
      role: GlobalRole;
      exp: number;
    };
    if (!decoded.uid || !decoded.exp || decoded.exp < Date.now()) {
      return null;
    }
    return { uid: decoded.uid, role: decoded.role };
  } catch {
    return null;
  }
}

export const SESSION_COOKIE_NAME = 'pf_session';

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https') {
    return true;
  }
  return Boolean(req.secure);
}

export function setSessionCookie(req: Request, res: Response, token: string): void {
  const https = isHttpsRequest(req);
  const maxAgeSec = Math.floor(TOKEN_TTL_MS / 1000);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${maxAgeSec}`,
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(req: Request, res: Response): void {
  const https = isHttpsRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
    https ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (https) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function passesCookieCsrfCheck(req: Request): boolean {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
    return true;
  }
  if (req.headers['x-requested-with'] === 'ProjectFlow') {
    return true;
  }
  const origin = req.headers.origin;
  const hostHeader = (req.headers['x-forwarded-host'] || req.headers.host || '').toString().split(',')[0].trim();
  if (origin && hostHeader) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === hostHeader) return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  let token: string | null = null;
  let authSource: 'bearer' | 'cookie' = 'bearer';

  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.slice(7).trim();
    authSource = 'bearer';
  } else {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[SESSION_COOKIE_NAME]) {
      token = cookies[SESSION_COOKIE_NAME];
      authSource = 'cookie';
    }
  }

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  if (authSource === 'cookie' && !passesCookieCsrfCheck(req)) {
    res.status(403).json({ error: 'Cross-site request validation failed.' });
    return;
  }

  const verified = verifyAuthToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Invalid or expired session token' });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, full_name, email, role, job_title, weekly_capacity_hours, is_active
       FROM users WHERE id = ?`
    )
    .get(verified.uid) as AuthUser | undefined;

  if (!user || user.is_active !== 1) {
    res.status(401).json({ error: 'Account is inactive or unavailable' });
    return;
  }

  req.user = user;
  next();
}

export function requireRole(...roles: GlobalRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions for this action' });
      return;
    }
    next();
  };
}

export function getProjectRole(userId: number, projectId: number): ProjectRole | null {
  const row = db
    .prepare(`SELECT project_role FROM project_members WHERE project_id = ? AND user_id = ?`)
    .get(projectId, userId) as { project_role: ProjectRole } | undefined;
  return row ? row.project_role : null;
}

export function canAccessProject(user: AuthUser, projectId: number): boolean {
  if (user.role === 'admin') return true;
  const project = db
    .prepare(`SELECT owner_id FROM projects WHERE id = ?`)
    .get(projectId) as { owner_id: number } | undefined;
  if (!project) return false;
  if (project.owner_id === user.id) return true;
  return getProjectRole(user.id, projectId) !== null;
}

export function canEditProjectContent(user: AuthUser, projectId: number): boolean {
  if (user.role === 'admin') return true;
  const project = db
    .prepare(`SELECT owner_id FROM projects WHERE id = ?`)
    .get(projectId) as { owner_id: number } | undefined;
  if (!project) return false;
  if (project.owner_id === user.id) return true;
  const projRole = getProjectRole(user.id, projectId);
  return projRole !== null && projRole !== 'viewer';
}

export function canManageProject(user: AuthUser, projectId: number): boolean {
  if (user.role === 'admin') return true;
  const project = db
    .prepare(`SELECT owner_id FROM projects WHERE id = ?`)
    .get(projectId) as { owner_id: number } | undefined;
  if (!project) return false;
  if (project.owner_id === user.id) return true;
  const projRole = getProjectRole(user.id, projectId);
  return user.role === 'pm' || projRole === 'manager';
}

export function logActivity(
  userId: number,
  projectId: number | null,
  action: string,
  entityType: string,
  entityId: number | null,
  summary: string
): void {
  db.prepare(
    `INSERT INTO activity_logs (project_id, user_id, action, entity_type, entity_id, summary)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(projectId, userId, action, entityType, entityId, summary);
}

export function parsePositiveInt(raw: string | undefined): number | null {
  if (!raw || !/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}

// Sliding-window in-memory brute-force rate limiter for authentication
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILED_ATTEMPTS = 8;
const loginFailures = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function getLoginRateLimitKeys(req: Request, email: string): string[] {
  const ip = getClientIp(req);
  const normalizedEmail = email.trim().toLowerCase();
  return [`ip:${ip}|email:${normalizedEmail}`, `ip:${ip}`];
}

export function checkLoginRateLimit(keys: string[]): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - LOGIN_WINDOW_MS;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    const limit = i === 0 ? MAX_FAILED_ATTEMPTS : MAX_FAILED_ATTEMPTS * 3;
    const recent = (loginFailures.get(key) || []).filter((ts) => ts > cutoff);
    if (recent.length > 0) {
      loginFailures.set(key, recent);
    } else {
      loginFailures.delete(key);
    }
    if (recent.length >= limit) {
      const oldest = recent[0];
      const retryAfterSec = Math.max(1, Math.ceil((oldest + LOGIN_WINDOW_MS - now) / 1000));
      return { allowed: false, retryAfterSec };
    }
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordLoginFailure(keys: string[]): void {
  const now = Date.now();
  const cutoff = now - LOGIN_WINDOW_MS;
  for (const key of keys) {
    const recent = (loginFailures.get(key) || []).filter((ts) => ts > cutoff);
    recent.push(now);
    loginFailures.set(key, recent);
  }
}

export function clearLoginFailures(keys: string[]): void {
  if (keys.length > 0) {
    loginFailures.delete(keys[0]);
  }
}
