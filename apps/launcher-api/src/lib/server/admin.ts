import { error, redirect } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import { getDb } from './db';
import { sessions, users } from './db/schema';
import { getRoleOverrides } from './roleToolAccess';
import { ADMIN_PANEL_CAPABILITY, ROLES, roleHasCapability, type Role } from '$lib/roles';

/**
 * The admin gate: the built-in `admin` role, or a role the role matrix grants the `adminPanel`
 * capability (role overrides only — a per-user grant does not open the panel). Without a session
 * the `/admin` page redirects to `/login` (`'page'`); an API answers 401 (`'api'`), since a fetch
 * that follows the redirect gets login HTML and a parse error instead of a status. 403 otherwise.
 */
export async function requireAdminPanel(
	locals: App.Locals,
	mode: 'page' | 'api',
	forbiddenMessage = 'Admins only.',
): Promise<NonNullable<App.Locals['user']>> {
	const user = locals.user;
	if (!user) {
		if (mode === 'page') throw redirect(303, '/login');
		throw error(401, 'Not authenticated');
	}
	const roleOverrides = await getRoleOverrides(user.role);
	if (!roleHasCapability(user.role, ADMIN_PANEL_CAPABILITY, roleOverrides)) {
		throw error(403, forbiddenMessage);
	}
	return user;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(raw: string): string {
	return raw.toLowerCase().trim();
}

export function isValidEmail(email: string): boolean {
	return EMAIL_RE.test(email);
}

export function isValidRole(value: string): value is Role {
	return (ROLES as string[]).includes(value);
}

/** Row shape for the admin user table (never includes the password hash). */
export interface AdminUserRow {
	id: string;
	email: string;
	name: string | null;
	role: Role;
	active: boolean;
	expiresAt: Date | null;
	createdAt: Date;
	sessionCount: number;
	lastSeenAt: Date | null;
}

export async function listUsers(): Promise<AdminUserRow[]> {
	const db = getDb();
	const rows = await db
		.select({
			id: users.id,
			email: users.email,
			name: users.name,
			role: users.role,
			active: users.active,
			expiresAt: users.expiresAt,
			createdAt: users.createdAt,
		})
		.from(users)
		.orderBy(users.createdAt);

	const sessionRows = await db
		.select({ userId: sessions.userId, createdAt: sessions.createdAt })
		.from(sessions);

	const counts = new Map<string, number>();
	const lastSeen = new Map<string, Date>();
	for (const s of sessionRows) {
		counts.set(s.userId, (counts.get(s.userId) ?? 0) + 1);
		const prev = lastSeen.get(s.userId);
		if (!prev || s.createdAt.getTime() > prev.getTime()) lastSeen.set(s.userId, s.createdAt);
	}

	return rows.map((r) => ({
		...r,
		sessionCount: counts.get(r.id) ?? 0,
		lastSeenAt: lastSeen.get(r.id) ?? null,
	}));
}

/** Number of accounts that are admins AND still able to log in (active + unexpired). */
export async function activeAdminCount(): Promise<number> {
	const rows = await getDb()
		.select({ expiresAt: users.expiresAt })
		.from(users)
		.where(and(eq(users.role, 'admin'), eq(users.active, true)));

	const now = Date.now();
	return rows.filter((r) => r.expiresAt === null || r.expiresAt.getTime() >= now).length;
}

/** A user's role, or `null` when there is no such user. */
export async function userRole(userId: string): Promise<Role | null> {
	const [row] = await getDb().select({ role: users.role }).from(users).where(eq(users.id, userId));
	return row?.role ?? null;
}

/** The user owning a session, or `null` when there is no such session. */
export async function sessionOwner(sessionId: string): Promise<string | null> {
	const [row] = await getDb()
		.select({ userId: sessions.userId })
		.from(sessions)
		.where(eq(sessions.id, sessionId));
	return row?.userId ?? null;
}

/**
 * Guard against an admin removing the last usable admin. `targetId` is the user
 * being changed; `change` describes whether the change makes them a non-admin or
 * unusable. Returns true when the change would leave zero usable admins.
 */
export async function wouldRemoveLastAdmin(targetId: string): Promise<boolean> {
	const [target] = await getDb()
		.select({ role: users.role, active: users.active, expiresAt: users.expiresAt })
		.from(users)
		.where(eq(users.id, targetId));
	if (!target) return false;

	const now = Date.now();
	const targetIsUsableAdmin =
		target.role === 'admin' &&
		target.active &&
		(target.expiresAt === null || target.expiresAt.getTime() >= now);
	if (!targetIsUsableAdmin) return false;

	return (await activeAdminCount()) <= 1;
}

/**
 * Whether giving `targetId` an expiry date would leave no admin without one. Only an admin can
 * clear an expiry, so once every admin has a date the last one to pass locks the panel for good.
 * False for a target that is not an active admin.
 */
export async function wouldLeaveNoPermanentAdmin(targetId: string): Promise<boolean> {
	const admins = await getDb()
		.select({ id: users.id, expiresAt: users.expiresAt })
		.from(users)
		.where(and(eq(users.role, 'admin'), eq(users.active, true)));
	if (!admins.some((a) => a.id === targetId)) return false;
	return !admins.some((a) => a.id !== targetId && a.expiresAt === null);
}

export async function sessionsForUser(userId: string) {
	return getDb()
		.select({
			id: sessions.id,
			expiresAt: sessions.expiresAt,
			createdAt: sessions.createdAt,
		})
		.from(sessions)
		.where(eq(sessions.userId, userId))
		.orderBy(sessions.createdAt);
}
