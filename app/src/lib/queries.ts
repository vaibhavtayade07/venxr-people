import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { File } from 'expo-file-system';

import { useMe } from './auth';
import { todayIst } from './format';
import { supabase } from './supabase';
import type {
  Appraisal, AppraisalCycle, AttentionKind, AttentionRow, Attendance, Badge, BadgeAward, Feedback, OneOnOne, PeerFeedbackRow, PeerRequest, BadgeIconName, DayPart, Employee, Expense, ExpenseCategory, Holiday,
  Goal, GoalUpdate, LeaveBalance, LeavePool, LeaveType, Office, OrgPerson, Policy, PolicyCategory, PolicyRead, PolicyVersion,
  Notification, Regularisation, ReqKind, Request, TeamRow, WfhBalance,
} from './types';

async function unwrap<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

const REQUEST_SELECT = '*, employee:employees!requests_employee_id_fkey(full_name, department), leave_type:leave_types(name, pool, is_private)';

// ---------- attendance ----------

export function useTodayAttendance() {
  const me = useMe();
  return useQuery({
    queryKey: ['attendance', 'today', me.id],
    queryFn: () =>
      // A day can have many sessions (0027), oldest first.
      unwrap<Attendance[]>(
        supabase.from('attendance').select('*').eq('employee_id', me.id).eq('work_date', todayIst()).order('check_in_at'),
      ),
  });
}

export function useConsent() {
  const me = useMe();
  return useQuery({
    queryKey: ['consent', me.id],
    queryFn: async () => {
      const row = await unwrap<{ location_v1: string | null; location_bg_v1: string | null } | null>(
        supabase.from('consents').select('location_v1, location_bg_v1').eq('employee_id', me.id).maybeSingle(),
      );
      return { location: Boolean(row?.location_v1), background: Boolean(row?.location_bg_v1) }; // background = v2, 0026
    },
  });
}

export function useAcceptConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(supabase.rpc('accept_location_consent', { p_background: true })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['consent'] }),
  });
}

export function useCheckIn() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fix: { lat: number; lng: number; accuracy: number | null; mocked: boolean }) =>
      unwrap<Attendance>(
        supabase.rpc('check_in', { p_lat: fix.lat, p_lng: fix.lng, p_accuracy_m: fix.accuracy, p_mocked: fix.mocked }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance'] }),
  });
}

export function useCheckOut() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (fix: { lat: number; lng: number } | null) =>
      unwrap<Attendance>(supabase.rpc('check_out', { p_lat: fix?.lat ?? null, p_lng: fix?.lng ?? null })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance'] }),
  });
}

export function useTeamAttendance(day: string) {
  return useQuery({
    queryKey: ['attendance', 'team', day],
    queryFn: () => unwrap<TeamRow[]>(supabase.rpc('team_attendance', { p_day: day })),
  });
}

// Own attendance between two dates (week strip, streak, profile stats). RLS: own, reports, admin.
export function useAttendanceRange(from: string, to: string, employeeId?: string) {
  const me = useMe();
  const who = employeeId ?? me.id;
  return useQuery({
    queryKey: ['attendance', 'range', who, from, to],
    queryFn: () =>
      unwrap<Attendance[]>(
        supabase.from('attendance').select('*').eq('employee_id', who).gte('work_date', from).lte('work_date', to).order('check_in_at'),
      ),
  });
}

// ---------- 0006: missed check-out fixes, team attention, nudges ----------

const REG_SELECT = '*, employee:employees!regularisations_employee_id_fkey(full_name), attendance:attendance(work_date, check_in_at)';

export function useMyRegularisations() {
  const me = useMe();
  return useQuery({
    queryKey: ['regularisations', 'mine', me.id],
    queryFn: () =>
      unwrap<Regularisation[]>(supabase.from('regularisations').select(REG_SELECT).eq('employee_id', me.id).order('created_at', { ascending: false })),
  });
}

export function usePendingRegularisations() {
  const me = useMe();
  return useQuery({
    queryKey: ['regularisations', 'approvals', me.id],
    queryFn: () =>
      unwrap<Regularisation[]>(
        supabase.from('regularisations').select(REG_SELECT).eq('status', 'pending').neq('employee_id', me.id).order('created_at'),
      ),
  });
}

export function useRequestRegularisation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { workDate: string; out: string; reason: string }) =>
      unwrap<Regularisation>(supabase.rpc('request_regularisation', { p_work_date: v.workDate, p_out: v.out, p_reason: v.reason })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['regularisations'] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
    },
  });
}

export function useDecideRegularisation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; approve: boolean; note: string }) =>
      unwrap<Regularisation>(supabase.rpc('decide_regularisation', { p_id: v.id, p_approve: v.approve, p_note: v.note })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['regularisations'] });
      qc.invalidateQueries({ queryKey: ['attendance'] });
    },
  });
}

export function useTeamAttention() {
  return useQuery({
    queryKey: ['attendance', 'attention'],
    queryFn: () => unwrap<AttentionRow[]>(supabase.rpc('team_attention')),
  });
}

export function useNudge() {
  return useMutation({
    mutationFn: (v: { employeeId: string; kind: AttentionKind }) =>
      unwrap(supabase.rpc('nudge', { p_employee_id: v.employeeId, p_kind: v.kind })),
  });
}

// A report's regular (not menstrual) WFH days this month, for the approval card.
export function useWfhUsedFor(employeeId: string, month?: string) {
  return useQuery({
    queryKey: ['requests', 'wfh-used-for', employeeId, month],
    queryFn: async () =>
      Number(await unwrap<number>(supabase.rpc('wfh_used_for', { p_employee_id: employeeId, p_month: month ?? null }))),
  });
}

// ---------- 0007: holidays ----------

export function useHolidays() {
  return useQuery({
    queryKey: ['holidays'],
    queryFn: () => unwrap<Holiday[]>(supabase.from('holidays').select('*').gte('day', `${todayIst().slice(0, 4)}-01-01`).order('day')),
    staleTime: 10 * 60000,
  });
}

// HR only (RLS holidays_write).
export function useSaveHoliday() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { day: string; name: string; remove?: boolean }) =>
      v.remove ? unwrap(supabase.from('holidays').delete().eq('day', v.day)) : unwrap(supabase.from('holidays').insert({ day: v.day, name: v.name })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['holidays'] }),
  });
}

// ---------- requests ----------

export function useMyRequests() {
  const me = useMe();
  return useQuery({
    queryKey: ['requests', 'mine', me.id],
    queryFn: () =>
      unwrap<Request[]>(
        supabase.from('requests').select(REQUEST_SELECT).eq('employee_id', me.id).order('created_at', { ascending: false }),
      ),
  });
}

export function useTodayWfh() {
  const me = useMe();
  const today = todayIst();
  return useQuery({
    queryKey: ['requests', 'wfh-today', me.id, today],
    queryFn: async () => {
      const rows = await unwrap<{ id: string }[]>(
        supabase.from('requests').select('id').eq('employee_id', me.id).eq('kind', 'wfh').eq('status', 'approved')
          .lte('start_date', today).gte('end_date', today),
      );
      return rows.length > 0;
    },
  });
}

// Pending requests the caller may decide: RLS already limits rows to own + reporting chain (+ all for admins).
export function usePendingApprovals() {
  const me = useMe();
  return useQuery({
    queryKey: ['requests', 'approvals', me.id],
    // Leave the caller already gave the first of two approvals (0022) waits for someone else.
    queryFn: async () =>
      (await unwrap<Request[]>(
        supabase.from('requests').select(REQUEST_SELECT).eq('status', 'pending').neq('employee_id', me.id)
          .order('start_date'),
      )).filter((r) => r.first_approved_by !== me.id),
  });
}

// Mirrors long_leave_days() in 0022: leave longer than this needs two approvals unless HR approves.
export const LONG_LEAVE_DAYS = 5;

export function useTeamUpcoming() {
  const me = useMe();
  const today = todayIst();
  return useQuery({
    queryKey: ['requests', 'team-upcoming', me.id, today],
    queryFn: () =>
      unwrap<Request[]>(
        supabase.from('requests').select(REQUEST_SELECT).in('status', ['pending', 'approved']).neq('employee_id', me.id)
          .gte('end_date', today).order('start_date').limit(100),
      ),
  });
}

// Team calendar (M2.4): others' pending and approved leave/WFH overlapping a date range. RLS limits rows to the
// caller's reporting chain (HR: everyone); menstrual WFH shows as ordinary WFH because its marker table is private.
export function useTeamRequestsInRange(from: string, to: string, enabled = true) {
  const me = useMe();
  return useQuery({
    queryKey: ['requests', 'team-range', me.id, from, to],
    enabled,
    queryFn: () =>
      unwrap<Request[]>(
        supabase.from('requests').select(REQUEST_SELECT).in('status', ['pending', 'approved']).neq('employee_id', me.id)
          .lte('start_date', to).gte('end_date', from).order('start_date'),
      ),
  });
}

export function useRequest(id: string) {
  return useQuery({
    queryKey: ['requests', 'one', id],
    queryFn: () => unwrap<Request>(supabase.from('requests').select(REQUEST_SELECT).eq('id', id).single()),
  });
}

export function useCreateRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: ReqKind; start: string; end: string; dayPart: DayPart; leaveTypeId: string | null; reason: string }) =>
      unwrap<Request>(
        supabase.rpc('create_request', {
          p_kind: v.kind, p_start: v.start, p_end: v.end, p_day_part: v.dayPart,
          p_leave_type_id: v.leaveTypeId, p_reason: v.reason,
        }),
      ),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['requests'] }),
  });
}

// ---------- WFH limits + menstrual WFH (0004) ----------

export function useWfhBalance() {
  const me = useMe();
  return useQuery({
    queryKey: ['requests', 'wfh-balance', me.id],
    queryFn: () => unwrap<WfhBalance>(supabase.rpc('wfh_balance')),
  });
}

// Ids of the caller's menstrual WFH requests. RLS: own + HR only, so managers never get these.
export function useMyMenstrualIds() {
  const me = useMe();
  return useQuery({
    queryKey: ['requests', 'menstrual-ids', me.id],
    queryFn: async () => {
      const rows = await unwrap<{ request_id: string }[]>(
        supabase.from('menstrual_wfh').select('request_id').eq('employee_id', me.id),
      );
      return new Set(rows.map((r) => r.request_id));
    },
  });
}

export function useRequestMenstrualWfh() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (date: string) => unwrap<Request>(supabase.rpc('request_menstrual_wfh', { p_date: date })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['requests'] }),
  });
}

export function useDecideRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; approve: boolean; note: string }) =>
      unwrap<Request>(supabase.rpc('decide_request', { p_request_id: v.id, p_approve: v.approve, p_note: v.note })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['balances'] });
    },
  });
}

export function useCancelRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap<Request>(supabase.rpc('cancel_request', { p_request_id: id })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['balances'] });
    },
  });
}

// ---------- leave ----------

export function useLeaveTypes() {
  return useQuery({
    queryKey: ['leave_types'],
    queryFn: () => unwrap<LeaveType[]>(supabase.from('leave_types').select('*').order('name')),
    staleTime: Infinity,
  });
}

// ---------- M2.1: HR edits leave types and the shared pool (RLS leave_types_write / leave_pools_write: is_admin) ----------

export function useLeavePools() {
  return useQuery({
    queryKey: ['leave_pools'],
    queryFn: () => unwrap<LeavePool[]>(supabase.from('leave_pools').select('name, yearly_quota, carry_max').order('name')),
  });
}

function invalidateLeave(qc: ReturnType<typeof useQueryClient>) {
  for (const k of ['leave_types', 'leave_pools', 'balances']) qc.invalidateQueries({ queryKey: [k] });
}

export function useSaveLeavePool() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: LeavePool) =>
      unwrap(supabase.from('leave_pools').update({ yearly_quota: v.yearly_quota, carry_max: v.carry_max }).eq('name', v.name).select('name').single()),
    onSuccess: () => invalidateLeave(qc),
  });
}

// New type when id is missing.
export function useSaveLeaveType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...v }: Omit<LeaveType, 'id'> & { id?: string }) =>
      id
        ? unwrap(supabase.from('leave_types').update(v).eq('id', id).select('id').single())
        : unwrap(supabase.from('leave_types').insert(v).select('id').single()),
    onSuccess: () => invalidateLeave(qc),
  });
}

// M2.8: HR carries unused days of `year` into the next year (0020). Returns how many people got days.
export const useCarryForward = () =>
  useRpcMutation<number, number>((year) => supabase.rpc('carry_forward_leave', { p_year: year }), ['balances']);

// Refused by the database once the type has requests or balances (foreign keys).
export function useDeleteLeaveType() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(supabase.from('leave_types').delete().eq('id', id).select('id').single()),
    onSuccess: () => invalidateLeave(qc),
  });
}

// One bucket per leave pool (0007: "Regular leave", 24 days shared) and per un-pooled type (e.g. Mental health).
export type Bucket = {
  key: string; name: string; quota: number; used: number; pending: number; available: number; isPrivate: boolean;
  carried: number; // included in quota (0020)
  parts: { type: LeaveType; used: number; pending: number }[];
};
export type Balances = { buckets: Bucket[]; bucketOf: (typeId: string) => Bucket | undefined };

const POOL_NAMES: Record<string, string> = { regular: 'Regular leave' };

// Mirrors leave_left() in 0007; the server re-checks on every request.
export function useBalances(employeeId?: string) {
  const me = useMe();
  const who = employeeId ?? me.id;
  const year = Number(todayIst().slice(0, 4));
  return useQuery({
    queryKey: ['balances', who, year],
    queryFn: async (): Promise<Balances> => {
      const [types, pools, used, pending, carry] = await Promise.all([
        unwrap<LeaveType[]>(supabase.from('leave_types').select('*').order('name')),
        unwrap<LeavePool[]>(supabase.from('leave_pools').select('*')),
        unwrap<LeaveBalance[]>(supabase.from('leave_balances').select('*').eq('employee_id', who).eq('year', year)),
        unwrap<Pick<Request, 'leave_type_id' | 'days'>[]>(
          supabase.from('requests').select('leave_type_id, days').eq('employee_id', who).eq('kind', 'leave')
            .eq('status', 'pending').gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`),
        ),
        unwrap<{ bucket: string; days: number }[]>(supabase.from('leave_carry').select('bucket, days').eq('employee_id', who).eq('year', year)),
      ]);
      const map = new Map<string, Bucket>();
      for (const t of types) {
        const key = t.pool ?? t.id;
        const pool = t.pool ? pools.find((p) => p.name === t.pool) : undefined;
        let b = map.get(key);
        if (!b) {
          const carried = Number(carry.find((c) => c.bucket === key)?.days ?? 0);
          b = {
            key, name: t.pool ? POOL_NAMES[t.pool] ?? t.pool : t.name, quota: Number(pool?.yearly_quota ?? t.yearly_quota) + carried,
            used: 0, pending: 0, available: 0, isPrivate: t.is_private, parts: [], carried,
          };
          map.set(key, b);
        }
        const u = Number(used.find((x) => x.leave_type_id === t.id)?.used ?? 0);
        const p = pending.filter((r) => r.leave_type_id === t.id).reduce((s, r) => s + Number(r.days), 0);
        b.parts.push({ type: t, used: u, pending: p });
        b.used += u;
        b.pending += p;
      }
      const buckets = [...map.values()].map((b) => ({ ...b, available: b.quota - b.used - b.pending }))
        .sort((x, y) => Number(x.isPrivate) - Number(y.isPrivate) || y.quota - x.quota);
      return { buckets, bucketOf: (id) => buckets.find((b) => b.parts.some((p) => p.type.id === id)) };
    },
  });
}

// ---------- people ----------

export function useEmployee(id: string | null | undefined) {
  return useQuery({
    queryKey: ['employee', id],
    enabled: Boolean(id),
    queryFn: () => unwrap<Employee>(supabase.from('employees').select('*').eq('id', id!).single()),
  });
}

export function useReports(managerId: string) {
  return useQuery({
    queryKey: ['reports', managerId],
    queryFn: () =>
      unwrap<Employee[]>(supabase.from('employees').select('*').eq('manager_id', managerId).eq('is_active', true).order('full_name')),
  });
}

// Colleagues whose birthday (MM-DD) is today in Pune.
export function useBirthdaysToday() {
  const md = todayIst().slice(5);
  return useQuery({
    queryKey: ['birthdays', md],
    queryFn: () =>
      unwrap<Pick<Employee, 'id' | 'full_name' | 'department'>[]>(
        supabase.from('employees').select('id, full_name, department').eq('birthday', md).eq('is_active', true),
      ),
    staleTime: 60 * 60000,
  });
}

// Active colleagues with a birthday in a month ('MM'), for the Home calendar.
export function useBirthdaysInMonth(mm: string) {
  return useQuery({
    queryKey: ['birthdays', 'month', mm],
    queryFn: () =>
      unwrap<Pick<Employee, 'id' | 'full_name' | 'birthday'>[]>(
        supabase.from('employees').select('id, full_name, birthday').like('birthday', `${mm}-%`).eq('is_active', true),
      ),
    staleTime: 60 * 60000,
  });
}

export function useHasReports() {
  const me = useMe();
  return useQuery({
    queryKey: ['has_reports', me.id],
    queryFn: async () => {
      const { count, error } = await supabase.from('employees').select('id', { count: 'exact', head: true })
        .eq('manager_id', me.id).eq('is_active', true);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });
}

// ---------- M0.3: profile photos (0016) and HR-edited details ----------

// Everyone's photo link by employee id, for avatars in lists (team, org chart, approvals).
export function useAvatars() {
  return useQuery({
    queryKey: ['avatars'],
    staleTime: 5 * 60_000,
    queryFn: async () => new Map(
      (await unwrap<{ id: string; photo_url: string | null }[]>(supabase.from('employees').select('id, photo_url').not('photo_url', 'is', null)))
        .map((e) => [e.id, photoUri(e.photo_url)!]),
    ),
  });
}

// employees.photo_url holds a path in the public `avatars` bucket (older rows may hold a full URL).
export function photoUri(photoUrl: string | null): string | null {
  if (!photoUrl) return null;
  return photoUrl.startsWith('http') ? photoUrl : supabase.storage.from('avatars').getPublicUrl(photoUrl).data.publicUrl;
}

// Uploads to avatars/<me>/<random>.jpg, saves it through set_my_photo (which checks ownership), then removes the old file.
// uri null removes the photo.
export function useSetMyPhoto() {
  const me = useMe();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (uri: string | null) => {
      let path: string | null = null;
      if (uri) {
        path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
        const { error } = await supabase.storage.from('avatars').upload(path, await new File(uri).bytes(), { contentType: 'image/jpeg' });
        if (error) throw error;
      }
      await unwrap(supabase.rpc('set_my_photo', { p_path: path }));
      if (me.photo_url && !me.photo_url.startsWith('http')) await supabase.storage.from('avatars').remove([me.photo_url]);
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['employee', me.id] }); qc.invalidateQueries({ queryKey: ['avatars'] }); },
  });
}

// HR only (RLS employees_update: is_admin).
export function useSaveEmployeeDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...v }: { id: string; designation: string | null; department: string | null; joined_on: string | null }) =>
      unwrap(supabase.from('employees').update(v).eq('id', id).select('id').single()),
    onSuccess: (_d, v) => {
      for (const k of [['employee', v.id], ['org'], ['directory']]) qc.invalidateQueries({ queryKey: k });
    },
  });
}

// ---------- M0.5: profile change requests (0019; RLS: own or HR) ----------

export type ProfileField = 'full_name' | 'designation' | 'department' | 'birthday';
export type ProfileChange = {
  id: string; employee_id: string; field: ProfileField; old_value: string | null; new_value: string | null;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled'; created_at: string; employee?: { full_name: string } | null;
};

export function useMyProfileChanges() {
  const me = useMe();
  return useQuery({
    queryKey: ['profile_changes', 'mine', me.id],
    queryFn: () => unwrap<ProfileChange[]>(
      supabase.from('profile_changes').select('*').eq('employee_id', me.id).order('created_at', { ascending: false }).limit(20)),
  });
}

export function useProfileChangesToReview() {
  const me = useMe();
  return useQuery({
    queryKey: ['profile_changes', 'review', me.id],
    queryFn: () => unwrap<ProfileChange[]>(
      supabase.from('profile_changes').select('*, employee:employees!profile_changes_employee_id_fkey(full_name)')
        .eq('status', 'pending').neq('employee_id', me.id).order('created_at')),
  });
}

export const useRequestProfileChange = () =>
  useRpcMutation((v: { field: ProfileField; value: string }) =>
    supabase.rpc('request_profile_change', { p_field: v.field, p_value: v.value }), ['profile_changes']);

export const useDecideProfileChange = () =>
  useRpcMutation((v: { id: string; approve: boolean }) =>
    supabase.rpc('decide_profile_change', { p_id: v.id, p_approve: v.approve }), ['profile_changes', 'employee', 'directory', 'org']);

// ---------- M0.6: audit log (0018; RLS: HR only) ----------

export type AuditEntry = {
  id: number; at: string; actor_id: string | null; action: 'insert' | 'update' | 'delete'; table_name: string;
  row_id: string | null; changes: unknown; actor: { full_name: string } | null;
};

export function useAuditLog() {
  return useQuery({
    queryKey: ['audit'],
    queryFn: () => unwrap<AuditEntry[]>(
      supabase.from('audit_log').select('*, actor:employees!audit_log_actor_id_fkey(full_name)').order('at', { ascending: false }).limit(200)),
  });
}

// ---------- M1: office geofences (super-admin writes, RLS offices_write) ----------

export function useOffices() {
  return useQuery({
    queryKey: ['offices'],
    queryFn: () => unwrap<Office[]>(supabase.from('offices').select('id, name, lat, lng, radius_m').order('name')),
  });
}

// New office when id is missing. .select().single() turns an RLS-filtered no-op into an error.
export function useSaveOffice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...v }: Omit<Office, 'id'> & { id?: string }) =>
      id
        ? unwrap(supabase.from('offices').update(v).eq('id', id).select('id').single())
        : unwrap(supabase.from('offices').insert(v).select('id').single()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['offices'] }),
  });
}

export function useDeleteOffice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => unwrap(supabase.from('offices').delete().eq('id', id).select('id').single()),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['offices'] }),
  });
}

// ---------- M7: org chart ----------

export function useOrg() {
  return useQuery({
    queryKey: ['org'],
    queryFn: () =>
      unwrap<OrgPerson[]>(
        supabase.from('employees').select('id, full_name, designation, department, manager_id, role').eq('is_active', true).order('full_name'),
      ),
  });
}

// Admin only (RLS employees_update). The employees_guard trigger (0002) refuses a reporting-line cycle.
// .select().single() makes an update RLS filtered to 0 rows an error instead of a silent no-op.
export function useSetManager() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; managerId: string | null }) =>
      unwrap(supabase.from('employees').update({ manager_id: v.managerId }).eq('id', v.id).select('id').single()),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['org'] });
      qc.invalidateQueries({ queryKey: ['employee', v.id] });
      qc.invalidateQueries({ queryKey: ['directory'] });
    },
  });
}

export function useDirectory() {
  return useQuery({
    queryKey: ['directory'],
    queryFn: () =>
      unwrap<Pick<Employee, 'id' | 'full_name' | 'designation' | 'department'>[]>(
        supabase.from('employees').select('id, full_name, designation, department').eq('is_active', true).order('full_name'),
      ),
  });
}

// ---------- badges (M4) ----------

const AWARD_SELECT =
  '*, badge:badges(name, icon), employee:employees!badge_awards_employee_id_fkey(full_name), giver:employees!badge_awards_awarded_by_fkey(full_name)';

export function useBadges() {
  return useQuery({
    queryKey: ['badges', 'list'],
    queryFn: () => unwrap<Badge[]>(supabase.from('badges').select('*').eq('is_active', true).order('name')),
  });
}

export function useBadgeFeed() {
  return useQuery({
    queryKey: ['badges', 'feed'],
    queryFn: () =>
      unwrap<BadgeAward[]>(
        supabase.from('badge_awards').select(AWARD_SELECT).eq('status', 'awarded').order('created_at', { ascending: false }).limit(50),
      ),
  });
}

// M4.5: awards given this month (IST), for the leaderboard. Company-wide, like the feed.
export function useBadgesThisMonth() {
  const month = todayIst().slice(0, 7);
  const [y, m] = month.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  return useQuery({
    queryKey: ['badges', 'month', month],
    queryFn: () =>
      unwrap<BadgeAward[]>(
        supabase.from('badge_awards').select(AWARD_SELECT)
          .eq('status', 'awarded').gte('created_at', `${month}-01T00:00:00+05:30`).lt('created_at', `${next}-01T00:00:00+05:30`),
      ),
  });
}

// Open nominations the caller may decide. RLS already limits rows to own, HR and the nominee's manager chain.
export function useNominationsToDecide() {
  const me = useMe();
  return useQuery({
    queryKey: ['badges', 'nominations', me.id],
    queryFn: () =>
      unwrap<BadgeAward[]>(
        supabase.from('badge_awards').select(AWARD_SELECT).eq('status', 'nominated')
          .neq('employee_id', me.id).neq('awarded_by', me.id).order('created_at'),
      ),
  });
}

export function useEmployeeBadges(employeeId: string) {
  return useQuery({
    queryKey: ['badges', 'of', employeeId],
    enabled: Boolean(employeeId),
    queryFn: () =>
      unwrap<BadgeAward[]>(
        supabase.from('badge_awards').select(AWARD_SELECT).eq('employee_id', employeeId).eq('status', 'awarded')
          .order('created_at', { ascending: false }),
      ),
  });
}

export function useCanAward() {
  const me = useMe();
  return useQuery({ queryKey: ['badges', 'can-award', me.id], queryFn: () => unwrap<boolean>(supabase.rpc('can_award')) });
}

export function useAwardBadge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { badgeId: string; employeeId: string; citation: string }) =>
      unwrap<BadgeAward>(supabase.rpc('award_badge', { p_badge_id: v.badgeId, p_employee_id: v.employeeId, p_citation: v.citation })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['badges'] }),
  });
}

export function useDecideNomination() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; approve: boolean }) =>
      unwrap<BadgeAward>(supabase.rpc('decide_nomination', { p_award_id: v.id, p_approve: v.approve })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['badges'] }),
  });
}

// HR only (RLS badges_write).
export function useCreateBadge() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { name: string; icon: BadgeIconName; description: string }) =>
      unwrap(supabase.from('badges').insert({ name: v.name, icon: v.icon, description: v.description || null })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['badges'] }),
  });
}

// ---------- notifications ----------

export function useNotifications() {
  const me = useMe();
  return useQuery({
    queryKey: ['notifications', me.id],
    queryFn: () =>
      unwrap<Notification[]>(
        supabase.from('notifications').select('*').eq('employee_id', me.id).order('created_at', { ascending: false }).limit(50),
      ),
    refetchInterval: 60000,
  });
}

export function useMarkAllRead() {
  const me = useMe();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      unwrap(supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('employee_id', me.id).is('read_at', null)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}

// ---------- M5 expenses (0008) ----------

// One literal (not concatenated) so supabase-js can type the select.
const EXPENSE_SELECT = '*, employee:employees!expenses_employee_id_fkey(full_name, department), approver:employees!expenses_approver_id_fkey(full_name), decider:employees!expenses_decided_by_fkey(full_name)';

export function useExpenseCategories() {
  return useQuery({
    queryKey: ['expense_categories'],
    queryFn: () => unwrap<ExpenseCategory[]>(supabase.from('expense_categories').select('*').order('sort')),
    staleTime: Infinity,
  });
}

export function useMyExpenses() {
  const me = useMe();
  return useQuery({
    queryKey: ['expenses', 'mine', me.id],
    queryFn: () =>
      unwrap<Expense[]>(supabase.from('expenses').select(EXPENSE_SELECT).eq('employee_id', me.id).order('created_at', { ascending: false })),
  });
}

// Claims waiting for the caller's decision; RLS limits rows to the reporting chain (+ all for HR).
export function usePendingExpenses() {
  const me = useMe();
  return useQuery({
    queryKey: ['expenses', 'approvals', me.id],
    queryFn: () =>
      unwrap<Expense[]>(supabase.from('expenses').select(EXPENSE_SELECT).eq('status', 'submitted').neq('employee_id', me.id).order('created_at')),
  });
}

// Finance desk (HR): every open claim, plus everything spent in the chosen month.
export function useFinanceExpenses(from: string, to: string) {
  return useQuery({
    queryKey: ['expenses', 'finance', from],
    queryFn: () =>
      unwrap<Expense[]>(
        supabase.from('expenses').select(EXPENSE_SELECT)
          .or(`status.in.(submitted,approved),and(spent_on.gte.${from},spent_on.lte.${to})`).order('spent_on'),
      ),
  });
}

export function useExpense(id: string) {
  return useQuery({
    queryKey: ['expenses', 'one', id],
    queryFn: () => unwrap<Expense>(supabase.from('expenses').select(EXPENSE_SELECT).eq('id', id).single()),
  });
}

// Short-lived link to a private receipt (Storage RLS: owner, chain, HR).
export function useReceiptUrl(path: string | null) {
  return useQuery({
    queryKey: ['receipt', path],
    enabled: Boolean(path),
    queryFn: async () => {
      const { data, error } = await supabase.storage.from('receipts').createSignedUrl(path!, 600);
      if (error) throw error;
      return data.signedUrl;
    },
    staleTime: 5 * 60000,
  });
}

export type ReceiptPhoto = { uri: string; mimeType?: string | null };

export function useCreateClaim() {
  const me = useMe();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      category: string; amount: number; spentOn: string; description: string; receipt: ReceiptPhoto | null; advanceId?: string | null;
    }) => {
      let path: string | null = null;
      if (v.receipt) {
        const type = v.receipt.mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
        path = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${type === 'image/png' ? 'png' : 'jpg'}`;
        const { error } = await supabase.storage.from('receipts').upload(path, await new File(v.receipt.uri).bytes(), { contentType: type });
        if (error) throw error;
      }
      const e = await unwrap<Expense>(supabase.rpc('create_claim', {
        p_category: v.category, p_amount: v.amount, p_spent_on: v.spentOn, p_description: v.description, p_receipt_path: path,
      }));
      // M5.7: put it against the open advance (checked by set_claim_advance; the claim stays if this fails).
      return v.advanceId ? unwrap<Expense>(supabase.rpc('set_claim_advance', { p_claim: e.id, p_advance: v.advanceId })) : e;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['expenses'] }),
  });
}

// ---------- M5.7: advances (0021) ----------

// The caller's advance that claims can still go against: approved or paid, not settled.
export function useOpenAdvance() {
  const me = useMe();
  return useQuery({
    queryKey: ['expenses', 'open-advance', me.id],
    queryFn: async () => (await unwrap<Expense[]>(
      supabase.from('expenses').select(EXPENSE_SELECT).eq('employee_id', me.id).eq('kind', 'advance')
        .in('status', ['approved', 'paid']).is('settled_at', null).limit(1)))[0] ?? null,
  });
}

export function useAdvanceClaims(advanceId: string | null) {
  return useQuery({
    queryKey: ['expenses', 'against', advanceId],
    enabled: Boolean(advanceId),
    queryFn: () => unwrap<Expense[]>(supabase.from('expenses').select(EXPENSE_SELECT).eq('advance_id', advanceId!).order('created_at')),
  });
}

function useExpenseMutation<V>(fn: (v: V) => PromiseLike<{ data: unknown; error: unknown }>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: V) => unwrap(fn(v)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['expenses'] }),
  });
}

export const useDecideClaim = () =>
  useExpenseMutation((v: { id: string; approve: boolean; note: string }) =>
    supabase.rpc('decide_claim', { p_id: v.id, p_approve: v.approve, p_note: v.note }));
export const useRequestAdvance = () =>
  useRpcMutation<{ category: string; amount: number; description: string }, Expense>((v) =>
    supabase.rpc('request_advance', { p_category: v.category, p_amount: v.amount, p_description: v.description }), ['expenses']);
export const useSettleAdvance = () => useExpenseMutation((id: string) => supabase.rpc('settle_advance', { p_id: id }));
export const usePayClaims = () => useExpenseMutation((ids: string[]) => supabase.rpc('pay_claims', { p_ids: ids }));
export const useSendBackClaim = () =>
  useExpenseMutation((v: { id: string; note: string }) => supabase.rpc('send_back_claim', { p_id: v.id, p_note: v.note }));
export const useWithdrawClaim = () => useExpenseMutation((id: string) => supabase.rpc('withdraw_claim', { p_id: id }));

// ---------- M8 appraisals + M9 goals (0010) ----------

const APPRAISAL_SELECT = '*, cycle:appraisal_cycles(*), employee:employees!appraisals_employee_id_fkey(full_name, manager_id, department), reviewer:employees!appraisals_reviewed_by_fkey(full_name), skipper:employees!appraisals_skip_by_fkey(full_name)';

// RLS: own, the manager line's reports, everyone for HR.
export function useAppraisals() {
  return useQuery({
    queryKey: ['appraisals', 'list'],
    queryFn: () => unwrap<Appraisal[]>(supabase.from('appraisals').select(APPRAISAL_SELECT).order('id')),
  });
}

export function useAppraisal(id: string) {
  return useQuery({
    queryKey: ['appraisals', 'one', id],
    queryFn: () => unwrap<Appraisal>(supabase.from('appraisals').select(APPRAISAL_SELECT).eq('id', id).single()),
  });
}

export function useCycles() {
  return useQuery({
    queryKey: ['appraisals', 'cycles'],
    queryFn: () => unwrap<AppraisalCycle[]>(supabase.from('appraisal_cycles').select('*').order('created_at', { ascending: false })),
  });
}

function useRpcMutation<V, R = unknown>(fn: (v: V) => PromiseLike<{ data: unknown; error: unknown }>, keys: string[]) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: V) => unwrap<R>(fn(v) as PromiseLike<{ data: R | null; error: unknown }>),
    onSuccess: () => keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] })),
  });
}

export const useCreateCycle = () =>
  useRpcMutation((v: { name: string; start: string; end: string; scale: number; participants: string[] | null }) =>
    supabase.rpc('create_cycle', { p_name: v.name, p_start: v.start, p_end: v.end, p_scale: v.scale, p_participants: v.participants }), ['appraisals']);
export const useCloseCycle = () => useRpcMutation((id: string) => supabase.rpc('close_cycle', { p_id: id }), ['appraisals']);
export const useSubmitSelfReview = () =>
  useRpcMutation((v: { id: string; text: string }) => supabase.rpc('submit_self_review', { p_id: v.id, p_text: v.text }), ['appraisals']);
export const useSubmitManagerReview = () =>
  useRpcMutation((v: { id: string; text: string; rating: number }) =>
    supabase.rpc('submit_manager_review', { p_id: v.id, p_text: v.text, p_rating: v.rating }), ['appraisals']);

export function useGoals(employeeId: string) {
  return useQuery({
    queryKey: ['goals', employeeId],
    enabled: Boolean(employeeId),
    queryFn: () =>
      unwrap<Goal[]>(supabase.from('goals').select('*').eq('employee_id', employeeId).neq('status', 'dropped').order('created_at')),
  });
}

export function useGoalUpdates(goalId: string) {
  return useQuery({
    queryKey: ['goals', 'updates', goalId],
    queryFn: () => unwrap<GoalUpdate[]>(supabase.from('goal_updates').select('*').eq('goal_id', goalId).order('created_at', { ascending: false }).limit(5)),
  });
}

export const useProposeGoal = () =>
  useRpcMutation((v: { employeeId: string; title: string; weight: number; description: string }) =>
    supabase.rpc('propose_goal', { p_employee: v.employeeId, p_title: v.title, p_weight: v.weight, p_description: v.description }), ['goals']);
export const useAgreeGoal = () => useRpcMutation((id: string) => supabase.rpc('agree_goal', { p_id: id }), ['goals']);
export const useDropGoal = () => useRpcMutation((id: string) => supabase.rpc('drop_goal', { p_id: id }), ['goals']);
export const useGoalProgress = () =>
  useRpcMutation((v: { id: string; pct: number; note: string }) =>
    supabase.rpc('update_goal_progress', { p_id: v.id, p_pct: v.pct, p_note: v.note }), ['goals']);

// Everyone active, for picking cycle participants (HR).
export function useActiveEmployees() {
  return useQuery({
    queryKey: ['employees', 'active'],
    queryFn: () => unwrap<Pick<Employee, 'id' | 'full_name' | 'department'>[]>(
      supabase.from('employees').select('id, full_name, department').eq('is_active', true).order('full_name')),
  });
}

// ---------- 0011 performance stretch ----------

export const useSubmitSkipReview = () =>
  useRpcMutation((v: { id: string; text: string }) => supabase.rpc('submit_skip_review', { p_id: v.id, p_text: v.text }), ['appraisals']);
export const useCalibrate = () =>
  useRpcMutation((v: { id: string; rating: number; note: string }) =>
    supabase.rpc('calibrate_rating', { p_id: v.id, p_rating: v.rating, p_note: v.note }), ['appraisals']);

export function usePeerFeedback(appraisalId: string) {
  return useQuery({
    queryKey: ['peer', 'for', appraisalId],
    queryFn: () => unwrap<PeerFeedbackRow[]>(supabase.rpc('peer_feedback_for', { p_appraisal: appraisalId })),
  });
}
export function useMyPeerRequests() {
  return useQuery({ queryKey: ['peer', 'mine'], queryFn: () => unwrap<PeerRequest[]>(supabase.rpc('my_peer_requests')) });
}
export const useRequestPeer = () =>
  useRpcMutation((v: { appraisalId: string; peerId: string }) =>
    supabase.rpc('request_peer_feedback', { p_appraisal: v.appraisalId, p_peer: v.peerId }), ['peer']);
export const useGivePeer = () =>
  useRpcMutation((v: { id: string; text: string }) => supabase.rpc('give_peer_feedback', { p_id: v.id, p_text: v.text }), ['peer']);

export function useOneOnOnes(employeeId: string) {
  return useQuery({
    queryKey: ['one_on_ones', employeeId],
    queryFn: () => unwrap<OneOnOne[]>(supabase.from('one_on_ones').select('*').eq('employee_id', employeeId).order('month', { ascending: false })),
  });
}
export const useSaveOneOnOne = () =>
  useRpcMutation((v: { employeeId: string; month: string; notes: string }) =>
    supabase.rpc('save_one_on_one', { p_employee: v.employeeId, p_month: v.month, p_notes: v.notes }), ['one_on_ones']);

const FEEDBACK_SELECT = '*, giver:employees!feedback_from_id_fkey(full_name), receiver:employees!feedback_to_id_fkey(full_name)';
// RLS: what I gave, what I got, my reports' (manager line), everyone's for HR.
export function useFeedback() {
  return useQuery({
    queryKey: ['feedback'],
    queryFn: () => unwrap<Feedback[]>(supabase.from('feedback').select(FEEDBACK_SELECT).order('created_at', { ascending: false }).limit(100)),
  });
}
export const useGiveFeedback = () =>
  useRpcMutation((v: { to: string; kind: 'praise' | 'suggestion'; text: string }) =>
    supabase.rpc('give_feedback', { p_to: v.to, p_kind: v.kind, p_text: v.text }), ['feedback']);

// Agreed goals of everyone the caller may see (own, manager line, HR: all), for the team dashboard.
export type TeamGoal = Goal & { employee: Pick<Employee, 'full_name' | 'department'> };
export function useTeamGoals() {
  return useQuery({
    queryKey: ['goals', 'team'],
    queryFn: () => unwrap<TeamGoal[]>(
      supabase.from('goals').select('*, employee:employees!goals_employee_id_fkey(full_name, department)').eq('status', 'agreed')),
  });
}

// ---------- M6 policy centre (0013) ----------

export function usePolicies() {
  return useQuery({
    queryKey: ['policies', 'list'],
    queryFn: () => unwrap<Omit<Policy, 'body'>[]>(
      supabase.from('policies').select('slug, title, category, version, effective_date, updated_at, pdf_path').order('title')),
  });
}

export function usePolicy(slug: string) {
  return useQuery({
    queryKey: ['policies', 'one', slug],
    enabled: Boolean(slug),
    queryFn: () => unwrap<Policy>(supabase.from('policies').select('*').eq('slug', slug).single()),
  });
}

export function usePolicyVersions(slug: string) {
  return useQuery({
    queryKey: ['policies', 'versions', slug],
    queryFn: () => unwrap<PolicyVersion[]>(
      supabase.from('policy_versions').select('slug, version, effective_date, created_at').eq('slug', slug).order('version', { ascending: false })),
  });
}

// RLS: own rows only. A policy is unread when there is no row or the row is for an older version.
export function useMyPolicyReads() {
  const me = useMe();
  return useQuery({
    queryKey: ['policies', 'reads', me.id],
    queryFn: () => unwrap<PolicyRead[]>(supabase.from('policy_reads').select('slug, version').eq('employee_id', me.id)),
  });
}

// M6.1: HR adds (slug null) or edits a policy. A picked PDF is uploaded first; save_policy checks it exists.
export function useSavePolicy() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: {
      slug: string | null; title: string; category: PolicyCategory; effective_date: string; body: string;
      pdf_path: string | null; pdf: File | null;
    }) => {
      let path = v.pdf_path;
      if (v.pdf) {
        path = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`;
        const { error } = await supabase.storage.from('policies').upload(path, await v.pdf.bytes(), { contentType: 'application/pdf' });
        if (error) throw error;
      }
      return unwrap<string>(supabase.rpc('save_policy', {
        p_slug: v.slug, p_title: v.title, p_category: v.category, p_effective_date: v.effective_date, p_body: v.body, p_pdf_path: path,
      }));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['policies'] }),
  });
}

// A 10-minute link to a policy PDF (private bucket; RLS: anyone signed in).
export async function policyPdfUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from('policies').createSignedUrl(path, 600);
  if (error) throw error;
  return data.signedUrl;
}

// HR (RLS policy_reads: own or admin): who confirmed reading which version of a policy.
export function usePolicyReaders(slug: string, enabled: boolean) {
  return useQuery({
    queryKey: ['policies', 'readers', slug],
    enabled,
    queryFn: () => unwrap<{ employee_id: string; version: number; read_at: string }[]>(
      supabase.from('policy_reads').select('employee_id, version, read_at').eq('slug', slug)),
  });
}

export const useMarkPolicyRead = () => useRpcMutation((slug: string) => supabase.rpc('mark_policy_read', { p_slug: slug }), ['policies']);

// Menstrual WFH eligibility (0004 employee_private). RLS: the person and HR read it; only HR writes it.
export function useMenstrualEligible(employeeId: string) {
  return useQuery({
    queryKey: ['employee_private', employeeId],
    queryFn: async () => (await unwrap<{ gender: string | null } | null>(
      supabase.from('employee_private').select('gender').eq('employee_id', employeeId).maybeSingle()))?.gender === 'female',
  });
}

export function useSetMenstrualEligible() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { employeeId: string; on: boolean }) =>
      unwrap(supabase.from('employee_private').upsert({ employee_id: v.employeeId, gender: v.on ? 'female' : null }).select().single()),
    onSuccess: (_d, v) => {
      qc.invalidateQueries({ queryKey: ['employee_private', v.employeeId] });
      qc.invalidateQueries({ queryKey: ['requests', 'wfh-balance'] });
    },
  });
}
