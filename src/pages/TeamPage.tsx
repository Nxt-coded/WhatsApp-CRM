import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Shield, UserPlus, Users, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { hasWorkspacePermission, useApp } from '../context/AppContext.tsx';
import { formatShortDate, titleCase } from '../lib/format.ts';

interface TeamMemberRow {
  id: string;
  status: string;
  title: string | null;
  displayName: string | null;
  invitedEmail: string | null;
  joinedAt: string | null;
  roleId: string;
  roleName: string;
  userEmail: string | null;
  userFullName: string | null;
  avatarUrl: string | null;
}

interface RoleRow {
  id: string;
  name: string;
  description: string | null;
  permissions: string[];
  isSystem: boolean;
}

const DEFAULT_AVATAR = '/src/assets/images/avatar_exec_2_1798280781498.jpg';

export function TeamPage() {
  const { activeWorkspace, toast } = useApp();
  const queryClient = useQueryClient();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [email, setEmail] = useState('');
  const [title, setTitle] = useState('');
  const [roleId, setRoleId] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const canManageTeam = hasWorkspacePermission(activeWorkspace?.permissions, 'team:manage');

  const { data, isLoading, error } = useQuery({
    queryKey: ['team', activeWorkspace?.tenantId],
    queryFn: async () => {
      const resp = await authFetch('/api/v1/team');
      if (!resp.ok) throw new Error('Unable to load team members');
      return (await resp.json()) as { members: TeamMemberRow[]; roles: RoleRow[] };
    },
    enabled: Boolean(activeWorkspace?.tenantId),
  });

  const members = data?.members ?? [];
  const roles = data?.roles ?? [];

  const allPermissionKeys = Array.from(
    new Set(roles.flatMap((r) => r.permissions || [])),
  ).sort();

  const handleOpenInvite = () => {
    if (!roleId && roles.length > 0) {
      const defaultRole =
        roles.find((r) => r.name.toLowerCase().includes('sales')) || roles[0];
      setRoleId(defaultRole.id);
    }
    setInviteOpen(true);
  };

  const handleInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleId) {
      toast('Please select a role for this team member.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const resp = await authFetch('/api/v1/team/invite', {
        method: 'POST',
        body: JSON.stringify({
          displayName: displayName.trim(),
          email: email.trim(),
          title: title.trim() || undefined,
          roleId,
        }),
      });
      const payload = (await resp.json()) as { error?: string };
      if (!resp.ok) {
        toast(payload.error || 'Unable to send invitation', 'error');
        return;
      }
      toast(`Invitation recorded for ${email.trim()}`, 'success');
      setDisplayName('');
      setEmail('');
      setTitle('');
      setInviteOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['team', activeWorkspace?.tenantId] });
    } catch {
      toast('Network error while inviting team member', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-white">
            Team &amp; Permissions
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            Manage workspace seats, inbox owners, and role-based access controls.
          </p>
        </div>
        {canManageTeam && (
          <button
            type="button"
            onClick={handleOpenInvite}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" />
            Invite Member
          </button>
        )}
      </div>

      {isLoading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
          Loading team directory…
        </div>
      ) : error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
          Unable to load team members right now. Please refresh and try again.
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Users className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Workspace Members
              </div>
              <span className="text-xs font-medium text-slate-500 tabular-nums dark:text-slate-400">
                {members.length} {members.length === 1 ? 'seat' : 'seats'} used
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-100 text-xs font-medium uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-3">Member</th>
                    <th className="px-5 py-3">Role</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Joined</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {members.map((m) => {
                    const name = m.userFullName || m.displayName || m.invitedEmail || 'Team Member';
                    const mail = m.userEmail || m.invitedEmail || '—';
                    return (
                      <tr key={m.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <img
                              src={m.avatarUrl || DEFAULT_AVATAR}
                              alt={name}
                              className="h-9 w-9 rounded-full object-cover object-top ring-1 ring-slate-200 dark:ring-slate-700"
                            />
                            <div className="min-w-0">
                              <div className="truncate font-medium text-slate-900 dark:text-white">
                                {name}
                              </div>
                              <div className="truncate text-xs text-slate-500 dark:text-slate-400">
                                {mail}
                                {m.title ? ` · ${m.title}` : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-5 py-3.5 font-medium text-slate-700 dark:text-slate-300">
                          {titleCase(m.roleName)}
                        </td>
                        <td className="px-5 py-3.5">
                          <span
                            className={`text-xs font-medium ${
                              m.status === 'active'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {titleCase(m.status)}
                          </span>
                        </td>
                        <td className="px-5 py-3.5 text-slate-500 tabular-nums dark:text-slate-400">
                          {m.joinedAt ? formatShortDate(m.joinedAt) : 'Pending invite'}
                        </td>
                      </tr>
                    );
                  })}
                  {members.length === 0 && (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-5 py-8 text-center text-sm text-slate-500 dark:text-slate-400"
                      >
                        No team members found in this workspace yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Shield className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                Role-Based Access Matrix
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Enforced server-side on every API route
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-100 font-medium uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="px-5 py-3">Permission</th>
                    {roles.map((r) => (
                      <th key={r.id} className="px-3 py-3 text-center whitespace-nowrap">
                        {titleCase(r.name)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {allPermissionKeys.map((perm) => (
                    <tr key={perm} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="px-5 py-2.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                        {perm}
                      </td>
                      {roles.map((r) => {
                        const has = hasWorkspacePermission(r.permissions, perm);
                        return (
                          <td key={`${r.id}_${perm}`} className="px-3 py-2.5 text-center">
                            <span
                              className={
                                has
                                  ? 'font-semibold text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-300 dark:text-slate-700'
                              }
                            >
                              {has ? 'Allowed' : '—'}
                            </span>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {inviteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="invite-member-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
              <h2 id="invite-member-title" className="text-base font-semibold text-slate-900 dark:text-white">
                Invite Team Member
              </h2>
              <button
                type="button"
                onClick={() => setInviteOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                aria-label="Close invite modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleInviteSubmit} className="space-y-4 p-5">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Chidinma Okafor"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Work Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="chidinma@company.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Job Title (optional)
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Sales Executive"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Access Role
                </label>
                <select
                  required
                  value={roleId}
                  onChange={(e) => setRoleId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-emerald-500 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {titleCase(r.name)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setInviteOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap shrink-0"
                >
                  {submitting ? 'Sending…' : 'Send Invite'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
