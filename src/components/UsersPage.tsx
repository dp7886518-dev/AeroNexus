import { useEffect, useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { api, ApiError } from '../lib/api.ts';
import type { AirportRecord, UserProfile, UserRole } from '../types.ts';

interface UsersPageProps {
  currentUser: UserProfile;
  airports: AirportRecord[];
}

const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Administrator',
  duty_manager: 'Duty Manager',
  operations_analyst: 'Operations Analyst',
};

export function UsersPage({ currentUser, airports }: UsersPageProps) {
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('duty_manager');
  const [assignedAirportCode, setAssignedAirportCode] = useState<string>('HYD');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; message: string } | null>(null);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listUsers();
      setUsers(res.users);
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
        password,
        role,
        assignedAirportCode: assignedAirportCode || null,
      });
      setUsers((prev) => [res.user, ...prev]);
      setFullName('');
      setEmail('');
      setPassword('');
      setRole('duty_manager');
      setAssignedAirportCode('HYD');
      setShowCreate(false);
      setFeedback({ type: 'ok', message: `Created operator account for ${res.user.email}.` });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to create operator.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleActive(target: UserProfile) {
    setFeedback(null);
    try {
      const res = await api.updateUser(target.id, { isActive: !target.isActive });
      setUsers((prev) => prev.map((u) => (u.id === res.user.id ? res.user : u)));
      setFeedback({
        type: 'ok',
        message: `${res.user.email} is now ${res.user.isActive ? 'active' : 'deactivated'}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        message: err instanceof ApiError ? err.message : 'Failed to update account status.',
      });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl lg:text-2xl font-semibold text-white tracking-tight">
            Users & Access Control
          </h1>
          <p className="mt-1 text-sm text-slate-400">
            Manage operator accounts, role-based permissions, and hub assignments.
          </p>
        </div>

        <button
          onClick={() => {
            setShowCreate((v) => !v);
            setFeedback(null);
          }}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-[#04101D] text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          <UserPlus className="w-4 h-4" />
          <span>{showCreate ? 'Close Form' : 'Add Operator'}</span>
        </button>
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
            <h2 className="text-base font-semibold text-white">Create Operator Account</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Password is hashed server-side using scrypt. Adding a{' '}
              <span className="font-mono text-[#00D9FF]">@gmail.com</span> address automatically
              enables Forgot Password Gmail OTP recovery for that management member.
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
            <label className="block text-xs font-medium text-slate-300 mb-1.5">Work Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="member@gmail.com"
              className="w-full h-10 px-3 rounded-lg bg-[#0A101B] border border-[#1E2D45] text-sm text-white focus:outline-none focus:border-sky-400"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1.5">
              Temporary Password
            </label>
            <input
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Min. 8 characters"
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
              <option value="admin">Administrator</option>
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

          <div className="flex items-end justify-end gap-2">
            <button
              type="submit"
              disabled={submitting}
              className="h-10 px-5 rounded-lg bg-sky-500 hover:bg-sky-400 disabled:bg-sky-800 text-[#04101D] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              {submitting ? 'Creating...' : 'Create Account'}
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
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Assigned Hub</th>
                <th className="py-3 px-4">OTP Recovery</th>
                <th className="py-3 px-4">Last Sign-In</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Action</th>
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
                  const isSelf = u.id === currentUser.id;
                  const otpEligible =
                    typeof u.gmailOtpEligible === 'boolean'
                      ? u.gmailOtpEligible
                      : /@(gmail|googlemail)\.com$/i.test(u.email);
                  return (
                    <tr key={u.id} className="hover:bg-[#111B2E] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-medium text-white">{u.fullName}</div>
                        <div className="text-[11px] font-mono text-slate-400">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-200">{ROLE_LABELS[u.role]}</td>
                      <td className="py-3 px-4 font-mono text-slate-300">
                        {u.assignedAirportCode || 'ALL'}
                      </td>
                      <td className="py-3 px-4 font-mono">
                        <span className={otpEligible ? 'text-[#00D9FF]' : 'text-slate-500'}>
                          {otpEligible ? 'Gmail OTP' : 'Password Only'}
                        </span>
                      </td>
                      <td className="py-3 px-4 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : 'Never'}
                      </td>
                      <td
                        className={`py-3 px-4 font-mono ${
                          u.isActive ? 'text-emerald-400' : 'text-rose-400'
                        }`}
                      >
                        {u.isActive ? 'Active' : 'Deactivated'}
                      </td>
                      <td className="py-3 px-4 text-right">
                        {isSelf ? (
                          <span className="text-[11px] text-slate-500">Current session</span>
                        ) : (
                          <button
                            onClick={() => void handleToggleActive(u)}
                            className="text-xs font-medium text-sky-400 hover:text-sky-300 cursor-pointer whitespace-nowrap"
                          >
                            {u.isActive ? 'Deactivate' : 'Reactivate'}
                          </button>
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
