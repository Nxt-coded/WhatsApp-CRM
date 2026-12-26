import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { and, eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { users, tenantMembers, roles, tenants } from '../db/schema.ts';

export interface TenantContext {
  tenantId: string;
  tenantName: string;
  currency: string;
  timezone: string;
  memberId: string;
  roleName: string;
  permissions: string[];
  isDemo: boolean;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  dbUser?: {
    id: string;
    firebaseUid: string;
    email: string;
    fullName: string;
    avatarUrl: string | null;
    isPlatformAdmin: boolean;
  };
  tenant?: TenantContext;
}

export const ROLE_PERMISSION_PRESETS: Record<string, string[]> = {
  Owner: ['*'],
  Administrator: [
    'contacts:read',
    'contacts:write',
    'contacts:import',
    'contacts:delete',
    'segments:manage',
    'campaigns:read',
    'campaigns:write',
    'campaigns:approve',
    'inbox:read',
    'inbox:reply',
    'inbox:assign',
    'ai:use',
    'ai:approve',
    'followups:manage',
    'automation:manage',
    'analytics:read',
    'team:manage',
    'templates:manage',
    'settings:manage',
    'billing:manage',
    'whatsapp:manage',
  ],
  'Marketing Manager': [
    'contacts:read',
    'contacts:write',
    'contacts:import',
    'segments:manage',
    'campaigns:read',
    'campaigns:write',
    'campaigns:approve',
    'inbox:read',
    'inbox:reply',
    'inbox:assign',
    'ai:use',
    'ai:approve',
    'followups:manage',
    'automation:manage',
    'analytics:read',
    'templates:manage',
  ],
  'Marketing Agent': [
    'contacts:read',
    'contacts:write',
    'segments:read',
    'campaigns:read',
    'campaigns:write',
    'inbox:read',
    'inbox:reply',
    'ai:use',
    'followups:manage',
    'templates:read',
  ],
  'Sales Representative': [
    'contacts:read',
    'contacts:write',
    'inbox:read',
    'inbox:reply',
    'ai:use',
    'ai:approve',
    'followups:manage',
    'analytics:read',
  ],
  Analyst: ['contacts:read', 'campaigns:read', 'analytics:read', 'followups:read'],
};

export function hasPermission(ctx: TenantContext | undefined, perm: string): boolean {
  if (!ctx) return false;
  if (ctx.permissions.includes('*')) return true;
  return ctx.permissions.includes(perm);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;

    const email = (decoded.email ?? `${decoded.uid}@user.local`).toLowerCase();
    const fullName = decoded.name ?? email.split('@')[0] ?? 'Team Member';
    const avatarUrl = decoded.picture ?? null;

    const [upserted] = await db
      .insert(users)
      .values({
        firebaseUid: decoded.uid,
        email,
        fullName,
        avatarUrl,
        isPlatformAdmin: false,
      })
      .onConflictDoUpdate({
        target: users.firebaseUid,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning({
        id: users.id,
        firebaseUid: users.firebaseUid,
        email: users.email,
        fullName: users.fullName,
        avatarUrl: users.avatarUrl,
        isPlatformAdmin: users.isPlatformAdmin,
      });

    req.dbUser = upserted;
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const requireTenant = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  if (!req.dbUser) {
    res.status(401).json({ error: 'Unauthorized' });
    return;
  }

  const headerTenantId = req.headers['x-tenant-id'];
  const requestedTenantId = typeof headerTenantId === 'string' && headerTenantId.trim() ? headerTenantId.trim() : null;

  try {
    let membershipRows;
    if (requestedTenantId) {
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      if (!uuidRegex.test(requestedTenantId)) {
        res.status(400).json({ error: 'Invalid workspace identifier' });
        return;
      }
      membershipRows = await db
        .select({
          memberId: tenantMembers.id,
          tenantId: tenants.id,
          tenantName: tenants.name,
          currency: tenants.currency,
          timezone: tenants.timezone,
          isDemo: tenants.isDemo,
          roleName: roles.name,
          permissions: roles.permissions,
        })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
        .innerJoin(roles, eq(tenantMembers.roleId, roles.id))
        .where(
          and(
            eq(tenantMembers.userId, req.dbUser.id),
            eq(tenantMembers.tenantId, requestedTenantId),
            eq(tenantMembers.status, 'active'),
          ),
        )
        .limit(1);
    } else {
      membershipRows = await db
        .select({
          memberId: tenantMembers.id,
          tenantId: tenants.id,
          tenantName: tenants.name,
          currency: tenants.currency,
          timezone: tenants.timezone,
          isDemo: tenants.isDemo,
          roleName: roles.name,
          permissions: roles.permissions,
        })
        .from(tenantMembers)
        .innerJoin(tenants, eq(tenantMembers.tenantId, tenants.id))
        .innerJoin(roles, eq(tenantMembers.roleId, roles.id))
        .where(and(eq(tenantMembers.userId, req.dbUser.id), eq(tenantMembers.status, 'active')))
        .limit(1);
    }

    const row = membershipRows[0];
    if (!row) {
      res.status(403).json({
        error: requestedTenantId
          ? 'Forbidden: You do not have access to this workspace'
          : 'No active workspace found. Please complete onboarding.',
        code: requestedTenantId ? 'TENANT_FORBIDDEN' : 'NO_WORKSPACE',
      });
      return;
    }

    req.tenant = {
      tenantId: row.tenantId,
      tenantName: row.tenantName,
      currency: row.currency,
      timezone: row.timezone,
      memberId: row.memberId,
      roleName: row.roleName,
      permissions: Array.isArray(row.permissions) ? row.permissions : [],
      isDemo: row.isDemo,
    };

    next();
  } catch (error) {
    console.error('Tenant resolution failed:', error);
    res.status(500).json({ error: 'Unable to verify workspace access' });
  }
};

export const requirePermission = (permission: string) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!hasPermission(req.tenant, permission)) {
      res.status(403).json({ error: `Forbidden: Missing permission ${permission}` });
      return;
    }
    next();
  };
};

export const requirePlatformAdmin = (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): void => {
  if (!req.dbUser?.isPlatformAdmin) {
    res.status(403).json({ error: 'Forbidden: Platform administrator access required' });
    return;
  }
  next();
};
