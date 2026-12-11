// Row shapes from supabase/migrations/0001_schema.sql.
export type Role = 'super_admin' | 'admin' | 'manager' | 'employee';
export type ReqKind = 'leave' | 'wfh';
export type ReqStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';
export type DayPart = 'full' | 'first_half' | 'second_half';

export type Employee = {
  id: string; email: string; full_name: string; photo_url: string | null;
  designation: string | null; department: string | null; manager_id: string | null;
  role: Role; joined_on: string | null; is_active: boolean;
  birthday: string | null; // 'MM-DD' (0006), optional
  must_change_password: boolean; // temporary password from HR (0024)
};

// M1 office geofence: check-in is allowed inside a square centred on the office, radius_m = half its side (0025), + GPS leeway.
export type Office = { id: string; name: string; lat: number; lng: number; radius_m: number };

// M7 org chart: the directory with reporting lines.
export type OrgPerson = Pick<Employee, 'id' | 'full_name' | 'designation' | 'department' | 'manager_id' | 'role'>;

export type Attendance = {
  id: string; employee_id: string; work_date: string; mode: 'office' | 'wfh'; office_id: string | null;
  check_in_at: string; check_out_at: string | null; auto_closed: boolean;
  late_minutes: number; regularised: boolean; // 0006
  geo_closed: boolean; // 0026: auto checked-out after leaving the office
};

// 0006: fix for an auto-closed (missed) check-out
export type Regularisation = {
  id: string; attendance_id: string; employee_id: string; check_out_at: string; reason: string;
  status: ReqStatus; decision_note: string | null; created_at: string;
  employee?: Pick<Employee, 'full_name'>;
  attendance?: Pick<Attendance, 'work_date' | 'check_in_at'>;
};

// 0006 team_attention()
export type AttentionKind = 'missed_check_in' | 'missed_check_out' | 'late';
export type AttentionRow = {
  employee_id: string; full_name: string; kind: AttentionKind; work_date: string;
  check_in_at: string | null; late_minutes: number | null;
};

export type Holiday = { day: string; name: string };

// 0007: pooled types share leave_pools.yearly_quota; private types store no reason.
export type LeaveType = {
  id: string; name: string; yearly_quota: number; pool: string | null; is_private: boolean;
  carry_max: number; // unused days that roll into next year (0020); pooled types use the pool's
};
export type LeavePool = { name: string; yearly_quota: number; carry_max: number };
export type LeaveBalance = { employee_id: string; leave_type_id: string; year: number; used: number };

export type Request = {
  id: string; employee_id: string; kind: ReqKind; leave_type_id: string | null;
  start_date: string; end_date: string; day_part: DayPart; days: number; reason: string;
  status: ReqStatus; approver_id: string | null; decided_by: string | null; decided_at: string | null;
  decision_note: string | null; created_at: string;
  first_approved_by: string | null; first_approved_at: string | null; // long leave, first of two approvals (0022)
  employee?: Pick<Employee, 'full_name' | 'department'>;
  leave_type?: Pick<LeaveType, 'name'> & Partial<Pick<LeaveType, 'pool' | 'is_private'>> | null;
};

// M4 badges (0005_badges.sql)
export type BadgeIconName = 'award' | 'star' | 'rocket' | 'heart' | 'zap' | 'trophy' | 'users' | 'lightbulb';
export type Badge = { id: string; name: string; icon: BadgeIconName; description: string | null; is_active: boolean };
export type BadgeAward = {
  id: string; badge_id: string; employee_id: string; awarded_by: string; citation: string;
  status: 'nominated' | 'awarded' | 'rejected'; decision_note: string | null; created_at: string;
  badge?: Pick<Badge, 'name' | 'icon'>;
  employee?: Pick<Employee, 'full_name'>;
  giver?: Pick<Employee, 'full_name'>;
};

// From rpc wfh_balance(); menstrual_* are null when the employee is not eligible.
export type WfhBalance = {
  month: string; wfh_used: number; wfh_limit: number;
  menstrual_used: number | null; menstrual_limit: number | null;
};

export type Notification = {
  id: string; title: string; body: string | null; link: string | null; read_at: string | null; created_at: string;
};

export type TeamRow = {
  employee_id: string; full_name: string; email: string; department: string | null;
  status: 'in_office' | 'wfh' | 'on_leave' | 'absent' | 'checked_out';
  mode: 'office' | 'wfh' | null; check_in_at: string | null; check_out_at: string | null;
  minutes: number | null; auto_closed: boolean;
};

// M5 expenses (0008_expenses.sql)
export type ExpenseStatus = 'submitted' | 'approved' | 'rejected' | 'paid' | 'withdrawn';
export type ExpenseCategory = { name: string; limit_inr: number | null; sort: number };
export type Expense = {
  id: string; ref: number; employee_id: string; category: string; amount: number; spent_on: string; description: string;
  receipt_path: string | null; status: ExpenseStatus; approver_id: string | null; decided_by: string | null;
  decided_at: string | null; reject_reason: string | null; paid_by: string | null; paid_at: string | null; created_at: string;
  kind: 'claim' | 'advance'; advance_id: string | null; // 0021: claims filed against an advance
  settled_at: string | null; settle_balance: number | null; // advance − its claims; > 0 the employee returns it
  employee?: Pick<Employee, 'full_name' | 'department'>;
  approver?: Pick<Employee, 'full_name'> | null;
  decider?: Pick<Employee, 'full_name'> | null;
};

// M8 appraisals + M9 goals (0010_appraisals_goals.sql)
export type AppraisalCycle = {
  id: string; name: string; period_start: string; period_end: string; scale_max: number;
  status: 'open' | 'closed'; created_at: string; closed_at: string | null;
};
export type AppraisalStatus = 'self_review' | 'manager_review' | 'reviewed' | 'closed';
export type Appraisal = {
  id: string; cycle_id: string; employee_id: string; self_review: string | null; manager_review: string | null;
  rating: number | null; reviewed_by: string | null; status: AppraisalStatus; self_at: string | null; reviewed_at: string | null;
  skip_review: string | null; skip_by: string | null; skip_at: string | null;             // 0011
  calibrated_rating: number | null; calibration_note: string | null; calibrated_by: string | null;
  cycle?: AppraisalCycle;
  employee?: Pick<Employee, 'full_name' | 'manager_id' | 'department'>;
  reviewer?: Pick<Employee, 'full_name'> | null;
  skipper?: Pick<Employee, 'full_name'> | null;
};
export type Goal = {
  id: string; employee_id: string; title: string; description: string | null; weight: number;
  status: 'proposed' | 'agreed' | 'dropped'; progress_pct: number; created_by: string;
  agreed_by: string | null; agreed_at: string | null; created_at: string;
};
export type GoalUpdate = { id: string; goal_id: string; progress_pct: number; note: string | null; created_at: string };

// 0011 stretch
export type PeerFeedbackRow = { id: string; peer_name: string | null; text: string | null; status: 'pending' | 'given'; given_at: string | null };
export type PeerRequest = { id: string; appraisal_id: string; about: string; cycle: string; created_at: string };
export type OneOnOne = {
  id: string; employee_id: string; month: string; manager_notes: string | null; employee_notes: string | null; updated_at: string;
};
export type Feedback = {
  id: string; from_id: string; to_id: string; kind: 'praise' | 'suggestion'; text: string; created_at: string;
  giver?: Pick<Employee, 'full_name'>; receiver?: Pick<Employee, 'full_name'>;
};

// M6 policy centre (0012 + 0013)
export type PolicyCategory = 'time_off' | 'money' | 'conduct';
export type Policy = {
  slug: string; title: string; body: string; category: PolicyCategory; version: number; effective_date: string; updated_at: string;
  pdf_path: string | null; // in the private `policies` bucket (0017)
};
export type PolicyVersion = { slug: string; version: number; effective_date: string; created_at: string };
export type PolicyRead = { slug: string; version: number };
