import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { useMe } from './auth';
import { todayIst } from './format';
import { supabase } from './supabase';
import type {
  Attendance, Badge, BadgeAward, BadgeIconName, DayPart, Employee, LeaveBalance, LeaveType, Notification, ReqKind, Request,
  TeamRow, WfhBalance,
} from './types';

async function unwrap<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

const REQUEST_SELECT = '*, employee:employees!requests_employee_id_fkey(full_name, department), leave_type:leave_types(name)';

// ---------- attendance ----------

export function useTodayAttendance() {
  const me = useMe();
  return useQuery({
    queryKey: ['attendance', 'today', me.id],
    queryFn: () =>
      unwrap<Attendance | null>(
        supabase.from('attendance').select('*').eq('employee_id', me.id).eq('work_date', todayIst()).maybeSingle(),
      ),
  });
}

export function useConsent() {
  const me = useMe();
  return useQuery({
    queryKey: ['consent', me.id],
    queryFn: async () => {
      const row = await unwrap<{ location_v1: string | null } | null>(
        supabase.from('consents').select('location_v1').eq('employee_id', me.id).maybeSingle(),
      );
      return Boolean(row?.location_v1);
    },
  });
}

export function useAcceptConsent() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => unwrap(supabase.rpc('accept_location_consent')),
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
    queryFn: () =>
      unwrap<Request[]>(
        supabase.from('requests').select(REQUEST_SELECT).eq('status', 'pending').neq('employee_id', me.id)
          .order('start_date'),
      ),
  });
}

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

export type BalanceRow = { type: LeaveType; quota: number; used: number; pending: number; available: number };

export function useBalances(employeeId?: string) {
  const me = useMe();
  const who = employeeId ?? me.id;
  const year = Number(todayIst().slice(0, 4));
  return useQuery({
    queryKey: ['balances', who, year],
    queryFn: async (): Promise<BalanceRow[]> => {
      const [types, used, pending] = await Promise.all([
        unwrap<LeaveType[]>(supabase.from('leave_types').select('*').order('name')),
        unwrap<LeaveBalance[]>(supabase.from('leave_balances').select('*').eq('employee_id', who).eq('year', year)),
        unwrap<Pick<Request, 'leave_type_id' | 'days'>[]>(
          supabase.from('requests').select('leave_type_id, days').eq('employee_id', who).eq('kind', 'leave')
            .eq('status', 'pending').gte('start_date', `${year}-01-01`).lte('start_date', `${year}-12-31`),
        ),
      ]);
      return types.map((t) => {
        const u = Number(used.find((b) => b.leave_type_id === t.id)?.used ?? 0);
        const p = pending.filter((r) => r.leave_type_id === t.id).reduce((s, r) => s + Number(r.days), 0);
        const quota = Number(t.yearly_quota);
        return { type: t, quota, used: u, pending: p, available: quota - u - p };
      });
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

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id).is('read_at', null)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
