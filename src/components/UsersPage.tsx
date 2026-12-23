import { useEffect, useState, type FormEvent } from 'react';
import { Crown, ShieldCheck, Trash2, UserPlus } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AirportRecord, UserProfile, UserRole } from '../types.ts';

interface UsersPageProps {
  currentUser: UserProfile;
  airports: AirportRecord[];
}

export function UsersPage({ currentUser, airports }: UsersPageProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [primaryOwnerEmail, setPrimaryOwnerEmail] = useState<string>('dp7886518@gmail.com');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('duty_manager');
  const [assignedAirportCode, setAssignedAirportCode] = useState<string>('HYD');
  const [grantPower, setGrantPower] = useState<boolean>(false);
  const [submitting, setSubmitting] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  const canGrantAdminOrPower = Boolean(
    currentUser.isRootOwner || (currentUser.role === 'admin' && currentUser.canManageAccess)
  );
  const isGmailInvite = /^[^\s@]+@(gmail\.com|googlemail\.com)$/i.test(email.trim());

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listUsers();
      setUsers(res.users);
      if (res.primaryOwnerEmail) setPrimaryOwnerEmail(res.primaryOwnerEmail);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load users.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadUsers();
  }, []);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);

    try {
      const res = await api.createUser({
        fullName: fullName.trim(),
        email: email.trim(),
        password: password.trim() ? password : undefined,
        role,
        assignedAirportCode: assignedAirportCode || null,
        canManageAccess: grantPower,
      });
      setUsers((prev) => [...prev, res.user]);
      setFullName('');
      setEmail('');
      setPassword('');
      setRole('duty_manager');
      setAssignedAirportCode('HYD');
      setGrantPower(false);
      setShowCreate(false);
      const roleLabel = res.user.role === 'admin' ? 'Administrator' : res.user.role.replace('_', ' ');
      const authNote = res.user.gmailOtpEligible
        ? ' They can now sign in immediately with Google.'
        : '';
      setFeedback({
        type: 'ok',
        message: `Granted access to ${res.user.email} (${roleLabel}${res.user.canManageAccess ? ' + Assign Powers' : ''}).${authNote}`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to create operator.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function patchUser(
    target: UserProfile,
    payload: {
      role?: UserRole;
      assignedAirportCode?: string | null;
      canManageAccess?: boolean;
      isActive?: boolean;
    },
    successMessage: string
  ) {
    setBusyId(target.id);
    setFeedback(null);
    try {
      const res = await api.updateUser(target.id, payload);
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setFeedback({ type: 'ok', message: successMessage });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to update user permissions.',
      });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteUser(target: UserProfile) {
    setBusyId(target.id);
    setFeedback(null);
    try {
      await api.deleteUser(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      setFeedback({ type: 'ok', message: `Removed account ${target.email}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to remove account.',
      });
    } finally {
      setBusyId(null);
    }
  }

  const activeCount = users.filter((u) => u.isActive).length;
  const adminCount = users.filter((u) => u.isActive && u.role === 'admin').length;
  const delegatedCount = users.filter((u) => u.isActive && u.canManageAccess && !u.isRootOwner).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-display font-semibold text-white tracking-tight">
            Users, Administrators &amp; Access Powers
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Root Owner (<span className="font-mono text-[#00D9FF]">{primaryOwnerEmail}</span>) controls access, assigns administrators, and delegates assignment powers.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setShowCreate((v) => !v);
            setFeedback(null);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-gradient-to-r from-[#2785FF] to-[#00D9FF] hover:brightness-110 text-[#04101D] text-xs font-semibold transition-all cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>{showCreate ? 'Close Form' : 'Allow Gmail / Add User'}</span>
        </button>
      </div>

      {/* Summary strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
        <div className="anx-panel rounded-xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-[#91A0B5]">Root Owner Authority</div>
            <div className="mt-1 font-mono font-semibold text-[#00D9FF] truncate">
              {primaryOwnerEmail}
            </div>
          </div>
          <Crown className="w-5 h-5 text-[#FFB547] shrink-0" />
        </div>
        <div className="anx-panel rounded-xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-[#91A0B5]">Active Administrators</div>
            <div className="mt-1 font-mono font-semibold text-[#F4F7FC] tabular-nums">
              {adminCount} active ({activeCount} total active users)
            </div>
          </div>
          <ShieldCheck className="w-5 h-5 text-[#22C98A] shrink-0" />
        </div>
        <div className="anx-panel rounded-xl p-4 flex items-center justify-between gap-3">
          <div>
            <div className="text-[#91A0B5]">Delegated Assign Powers</div>
            <div className="mt-1 font-mono font-semibold text-[#A288FF] tabular-nums">
              {delegatedCount} delegated operator(s)
            </div>
          </div>
          <UserPlus className="w-5 h-5 text-[#A288FF] shrink-0" />
        </div>
      </div>

      {feedback && (
        <div
          className={`px-4 py-3 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-200'
              : 'bg-rose-950/30 border-rose-800/60 text-rose-200'
          }`}
        >
          {feedback.message}
        </div>
      )}

      {showCreate && (
        <form
          onSubmit={handleCreate}
          className="rounded-xl bg-[#0D1422] border border-sky-500/40 p-6 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
        >
          <div className="md:col-span-2 lg:col-span-3">
            <h2 className="text-base font-semibold text-white">Authorize Gmail or Add Operator</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Enter any <span className="font-mono text-[#00D9FF]">@gmail.com</span> address to allow immediate{' '}
              <span className="text-slate-200 font-medium">Sign in with Google</span> access (password optional) and OTP recovery.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Full Name</label>
            <input
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Operator Name"
              className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Work Email / Gmail
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="authorized.user@gmail.com"
              className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              {isGmailInvite ? 'Password (Optional for Gmail)' : 'Initial Password'}
            </label>
            <input
              type="password"
              required={!isGmailInvite}
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={isGmailInvite ? 'Leave blank for Google Sign-In only' : 'Min. 8 characters'}
              className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Role</label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as UserRole)}
              className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white focus:outline-none focus:border-sky-400"
            >
              <option value="duty_manager">Duty Manager</option>
              <option value="operations_analyst">Operations Analyst</option>
              {canGrantAdminOrPower && <option value="admin">Administrator</option>}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Assigned Hub</label>
            <select
              value={assignedAirportCode}
              onChange={(e) => setAssignedAirportCode(e.target.value)}
              className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white focus:outline-none focus:border-sky-400"
            >
              <option value="">All Hubs</option>
              <optgroup label="India">
                {airports
                  .filter((a) => a.country === 'India')
                  .map((a) => (
                    <option key={a.iataCode} value={a.iataCode}>
                      {a.iataCode} — {a.city}
                    </option>
                  ))}
              </optgroup>
              <optgroup label="International">
                {airports
                  .filter((a) => a.country !== 'India')
                  .map((a) => (
                    <option key={a.iataCode} value={a.iataCode}>
                      {a.iataCode} — {a.city}, {a.country}
                    </option>
                  ))}
              </optgroup>
            </select>
          </div>

          <div className="flex flex-col justify-end gap-3">
            {canGrantAdminOrPower && (
              <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={grantPower}
                  onChange={(e) => setGrantPower(e.target.checked)}
                  className="w-4 h-4 rounded border-[#1E2D45] bg-[#0A101B] accent-[#00D9FF]"
                />
                <span>Grant Assign Powers (can assign operators &amp; hubs)</span>
              </label>
            )}
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-sky-800 text-[#04101D] text-xs font-semibold cursor-pointer whitespace-nowrap w-fit"
            >
              {submitting ? 'Authorizing...' : isGmailInvite ? 'Grant Gmail Access' : 'Create Account'}
            </button>
          </div>
        </form>
      )}

      {error && (
        <div className="px-4 py-3 rounded-lg bg-rose-950/30 border border-rose-800/60 text-sm text-rose-200">
          {error}
        </div>
      )}

      <div className="anx-panel rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#1E2D45] bg-[#0A101B] text-[11px] font-medium text-slate-400">
                <th className="py-3 px-4">Operator</th>
                <th className="py-3 px-4">Role / Admin</th>
                <th className="py-3 px-4">Assigned Hub</th>
                <th className="py-3 px-4">Assign Powers</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4">Last Sign-In</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1E2D45] text-xs">
              {loading ? (
                Array.from({ length: 3 }).map((_, idx) => (
                  <tr key={idx}>
                    <td colSpan={7} className="py-3.5 px-4">
                      <div className="h-4 rounded bg-[#162238] animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 px-4 text-center text-slate-400">
                    No operator accounts registered yet.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isOwner = Boolean(u.isRootOwner || u.email.toLowerCase() === primaryOwnerEmail);
                  const isSelf = u.id === currentUser.id;
                  const rowBusy = busyId === u.id;
                  const canEditRoleOrPower =
                    !isOwner &&
                    !isSelf &&
                    (canGrantAdminOrPower || u.role !== 'admin');

                  return (
                    <tr key={u.id} className="hover:bg-[#111B2E] transition-colors">
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-white">{u.fullName}</span>
                          {isOwner && (
                            <span className="px-1.5 py-0.5 rounded bg-[#FFB547]/15 border border-[#FFB547]/40 text-[10px] font-mono text-[#FFB547]">
                              ROOT OWNER
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400">{u.email}</div>
                        <div className="mt-0.5 text-[10px] font-mono text-slate-500">
                          {u.hasPassword === false
                            ? 'Google Sign-In only'
                            : u.gmailOtpEligible
                            ? 'Google Sign-In + Password'
                            : 'Password sign-in'}
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        {isOwner ? (
                          <span className="font-mono text-[#00D9FF] font-semibold">
                            Administrator (Owner)
                          </span>
                        ) : (
                          <select
                            aria-label={`Role for ${u.email}`}
                            disabled={rowBusy || !canEditRoleOrPower}
                            value={u.role}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRole;
                              void patchUser(
                                u,
                                { role: nextRole },
                                `Updated ${u.email} role to ${nextRole === 'admin' ? 'Administrator' : nextRole.replace('_', ' ')}.`
                              );
                            }}
                            className="h-8 px-2 rounded-md bg-[#0A101B] border border-[#1E2D45] text-xs text-white focus:outline-none focus:border-sky-400 disabled:opacity-55"
                          >
                            <option value="duty_manager">Duty Manager</option>
                            <option value="operations_analyst">Operations Analyst</option>
                            {(canGrantAdminOrPower || u.role === 'admin') && (
                              <option value="admin">Administrator</option>
                            )}
                          </select>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {isOwner ? (
                          <span className="font-mono text-slate-300">ALL HUBS</span>
                        ) : (
                          <select
                            aria-label={`Assigned hub for ${u.email}`}
                            disabled={rowBusy || isSelf}
                            value={u.assignedAirportCode || ''}
                            onChange={(e) => {
                              const nextHub = e.target.value || null;
                              void patchUser(
                                u,
                                { assignedAirportCode: nextHub },
                                `Assigned ${u.email} to ${nextHub || 'All Hubs'}.`
                              );
                            }}
                            className="h-8 px-2 rounded-md bg-[#0A101B] border border-[#1E2D45] text-xs font-mono text-slate-200 focus:outline-none focus:border-sky-400 disabled:opacity-55 max-w-[140px]"
                          >
                            <option value="">ALL HUBS</option>
                            {airports.map((a) => (
                              <option key={a.iataCode} value={a.iataCode}>
                                {a.iataCode} — {a.city}
                              </option>
                            ))}
                          </select>
                        )}
                      </td>

                      <td className="py-3 px-4">
                        {isOwner ? (
                          <span className="font-mono text-[#22C98A]">Full Authority</span>
                        ) : (
                          <button
                            type="button"
                            disabled={rowBusy || isSelf || !canGrantAdminOrPower}
                            onClick={() =>
                              void patchUser(
                                u,
                                { canManageAccess: !u.canManageAccess },
                                `${!u.canManageAccess ? 'Granted' : 'Revoked'} assignment powers for ${u.email}.`
                              )
                            }
                            className={`h-7 px-2.5 rounded-md border text-[11px] font-mono cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-colors ${
                              u.canManageAccess
                                ? 'bg-[#A288FF]/18 border-[#A288FF]/50 text-[#C9B8FF]'
                                : 'bg-[#0A101B] border-[#1E2D45] text-slate-400 hover:text-white'
                            }`}
                          >
                            {u.canManageAccess ? 'Power: Can Assign' : 'Standard'}
                          </button>
                        )}
                      </td>

                      <td
                        className={`py-3 px-4 font-mono ${
                          u.isActive ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Suspended'}
                      </td>

                      <td className="py-3 px-4 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                      </td>

                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        {isOwner ? (
                          <span className="text-[11px] font-mono text-slate-500">Protected</span>
                        ) : isSelf ? (
                          <span className="text-[11px] text-slate-500">Current session</span>
                        ) : (
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={rowBusy}
                              onClick={() =>
                                void patchUser(
                                  u,
                                  { isActive: !u.isActive },
                                  `${u.email} is now ${!u.isActive ? 'active' : 'suspended'}.`
                                )
                              }
                              className={`px-2.5 py-1 rounded-md border text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                                u.isActive
                                  ? 'border-amber-500/40 text-amber-300 hover:bg-amber-500/10'
                                  : 'border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10'
                              }`}
                            >
                              {u.isActive ? 'Suspend' : 'Grant Access'}
                            </button>
                            <button
                              type="button"
                              disabled={rowBusy || (u.role === 'admin' && !canGrantAdminOrPower)}
                              onClick={() => void handleDeleteUser(u)}
                              aria-label={`Remove ${u.email}`}
                              title={`Remove ${u.email}`}
                              className="p-1.5 rounded-md border border-rose-500/35 text-rose-400 hover:bg-rose-500/15 cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
