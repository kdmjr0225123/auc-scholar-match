export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type AppRole = 'admin' | 'user';

export type School = 'morehouse' | 'spelman' | 'clark_atlanta' | 'morris_brown';

export interface StudentProfile {
  id: string;
  user_id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  school: School;
  gpa: number;
  major: string;
  graduation_year: number;
  resume_url: string | null;
  created_at: string;
  updated_at: string;
}

export type ApplicationStatus = 'saved' | 'applied' | 'completed';

export interface StudentApplication {
  id: string;
  user_id: string;
  scholarship_id: string;
  status: ApplicationStatus;
  applied_at: string;
  created_at: string;
  updated_at: string;
}

export type PipelineStatus = 'pending' | 'approved' | 'quarantined';
export type LinkStatus = 'unchecked' | 'ok' | 'broken' | 'redirected' | 'captcha' | 'timeout' | 'aggregator';

export interface Scholarship {
  id: string;
  name: string;
  description: string;
  provider: string;
  award_amount: number;
  deadline: string;
  application_url: string;
  application_requirements?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  pipeline_status: PipelineStatus | null;
  link_status: LinkStatus | null;
  link_checked_at: string | null;
  quarantine_reason: string | null;
  // Award semantics (credibility migration): what award_amount means.
  // award_period 'unknown' / recipient_type 'unknown' = unclassified,
  // excluded from public totals until reviewed.
  award_period?: string | null;
  renewable?: boolean | null;
  renewable_years?: number | null;
  amount_min?: number | null;
  amount_max?: number | null;
  recipient_type?: string | null;
  service_obligation?: boolean | null;
  service_obligation_note?: string | null;
  // Pipeline-classified application path: 'direct_form' (straight to the
  // sponsor form) / 'account_required' / null = unclassified. Drives the
  // Direct apply tag and quick-wins effort ordering (src/lib/effort.ts).
  apply_type?: string | null;
  apply_notes?: string | null;
}

export interface EligibilityRule {
  id: string;
  scholarship_id: string;
  min_gpa: number | null;
  max_gpa: number | null;
  eligible_schools: School[];
  eligible_majors: string[];
  graduation_year_min: number | null;
  graduation_year_max: number | null;
  keywords: string[];
  gender?: string | null;
  fields?: string[] | null;
  enrollment_level?: string | null;
  identity?: string[] | null;
  requires_nomination?: boolean | null;
  created_at: string;
  updated_at: string;
}

export interface UserRole {
  id: string;
  user_id: string;
  role: AppRole;
}

export type ReviewFixPriority = 'high' | 'medium' | 'low';

export interface ResumeReviewFix {
  priority: ReviewFixPriority;
  title: string;
  detail: string;
}

export interface ResumeReviewCategoryScores {
  ats_readability: number;
  clarity: number;
  impact: number;
  completeness: number;
}

export type ResumeEditType = 'cut' | 'rewrite' | 'add' | 'note';
export type ResumeEditCategory = 'ats_readability' | 'clarity' | 'impact' | 'completeness' | 'tailoring';

// The red-ink markup layer: each edit anchors to an exact substring of
// `resume_text` (copied verbatim by the model) so the frontend can locate
// and mark it up inline, rather than just listing advice in the abstract.
export interface ResumeEdit {
  type: ResumeEditType;
  anchor: string;
  replacement: string;
  comment: string;
  category: ResumeEditCategory;
  priority: ReviewFixPriority;
}

// Deterministic, code-computed facts about the resume — never LLM-judged.
// These are what let the score be explained ("here's what we actually
// found on the page") rather than just asserted, and they're used
// server-side to floor/cap the LLM's category scores so a subjective
// score can never contradict an objective, checkable fact.
export interface ResumeDeterministicChecks {
  has_contact_info: boolean;
  sections_found: string[];
  sections_expected: string[];
  quantified_terms_per_100_words: number;
  word_count: number;
  anchors_verified: number;
  anchors_total: number;
}

export interface ResumeReview {
  id: string;
  user_id: string;
  resume_path: string;
  overall_score: number;
  category_scores: ResumeReviewCategoryScores;
  fixes: ResumeReviewFix[];
  edits: ResumeEdit[];
  summary: string | null;
  tailored_note: string | null;
  resume_text: string | null;
  model: string;
  created_at: string;
  rubric_version: string;
  checks: ResumeDeterministicChecks | Record<string, never>;
}

export interface Database {
  public: {
    Tables: {
      student_profiles: {
        Row: StudentProfile;
        Insert: Omit<StudentProfile, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string; };
        Update: Partial<StudentProfile>;
      };
      scholarships: {
        Row: Scholarship;
        Insert: Omit<Scholarship, 'id' | 'created_at' | 'updated_at' | 'is_active'> & { id?: string; created_at?: string; updated_at?: string; is_active?: boolean; };
        Update: Partial<Scholarship>;
      };
      eligibility_rules: {
        Row: EligibilityRule;
        Insert: Omit<EligibilityRule, 'id' | 'created_at' | 'updated_at'> & { id?: string; created_at?: string; updated_at?: string; };
        Update: Partial<EligibilityRule>;
      };
      user_roles: {
        Row: UserRole;
        Insert: Omit<UserRole, 'id'> & { id?: string; };
        Update: Partial<UserRole>;
      };
      student_applications: {
        Row: StudentApplication;
        Insert: Omit<StudentApplication, 'id' | 'applied_at' | 'created_at' | 'updated_at'> & { id?: string; applied_at?: string; created_at?: string; updated_at?: string; };
        Update: Partial<StudentApplication>;
      };
      resume_reviews: {
        Row: ResumeReview;
        Insert: Omit<ResumeReview, 'id' | 'created_at'> & { id?: string; created_at?: string; };
        Update: Partial<ResumeReview>;
      };
    };
    Enums: {
      app_role: AppRole;
      school: School;
    };
  };
}

// ---------------------------------------------------------------------------
// Elevaid Pro (Phase 1). See supabase/migrations/20261219120000_pro_tier_phase1.sql
// ---------------------------------------------------------------------------

export type ProSource = 'pilot' | 'school_sponsor' | 'paid';

export interface ProEntitlement {
  user_id: string;
  source: ProSource;
  sponsor_school: School | null;
  granted_at: string;
  expires_at: string | null;
}

export interface Essay {
  id: string;
  user_id: string;
  scholarship_id: string | null;
  title: string;
  prompt: string;
  word_limit: number | null;
  created_at: string;
  updated_at: string;
}

export type EssayDraftKind = 'outline' | 'draft';

export interface EssayDraft {
  id: string;
  essay_id: string;
  user_id: string;
  version: number;
  kind: EssayDraftKind;
  body: string;
  word_count: number;
  created_at: string;
}

export type EssayNoteKind = 'vague' | 'generic' | 'missing_story' | 'off_prompt' | 'strength';

export interface EssayNote {
  anchor: string;
  kind: EssayNoteKind;
  comment: string;
  question: string;
}

export interface EssayScoreChange { key: string; from: number; to: number; }

export interface EssayCritique {
  id: string;
  essay_id: string;
  draft_id: string;
  user_id: string;
  previous_critique_id: string | null;
  scores: Record<string, number>;
  overall_score: number;
  notes: EssayNote[];
  questions: string[];
  summary: string | null;
  comparison: {
    previous_overall: number;
    scores: { improved: EssayScoreChange[]; regressed: EssayScoreChange[]; unchanged: string[] };
    got_stronger: string[];
    still_needs_work: string[];
  } | null;
  guardrail: {
    redactions?: number;
    notes_dropped?: number;
    length_status?: 'no_limit' | 'short' | 'within' | 'over';
    word_count?: number;
    word_limit?: number | null;
  };
  model: string;
  rubric_version: string;
  created_at: string;
}

export interface StudentStory {
  id: string;
  user_id: string;
  title: string;
  summary: string;
  created_at: string;
}

export interface EssayStoryLink {
  essay_id: string;
  story_id: string;
  user_id: string;
}

export type CriterionKey = 'field' | 'service' | 'leadership' | 'gpa' | 'need';

export interface CriterionMapEntry {
  key: CriterionKey;
  label: string;
  emphasis: 'stated' | 'implied' | 'not_mentioned';
  detail: string;
  coverage: 'strong' | 'weak' | 'missing';
  evidence: string[];
  note: string;
}

export interface ResumeFlag {
  kind: 'gap' | 'weak_line' | 'missing_evidence';
  criterion: CriterionKey;
  impact: 'high' | 'medium' | 'low';
  anchor: string;
  issue: string;
  why: string;
  how_to_fix: string;
}

export interface ScholarshipResumeReview {
  id: string;
  user_id: string;
  scholarship_id: string;
  previous_review_id: string | null;
  resume_source: 'profile_pdf' | 'pasted';
  resume_text: string;
  fit_score: number;
  criteria_map: CriterionMapEntry[];
  flags: ResumeFlag[];
  gpa_advice: { decision: 'show' | 'omit' | 'unknown'; student_gpa: number | null; min_gpa: number | null; reason: string };
  improvement: {
    fit_from: number;
    fit_to: number;
    criteria: { improved: EssayScoreChange[]; regressed: EssayScoreChange[]; unchanged: string[] };
    resolved_flags: string[];
  } | null;
  guardrail: { redactions?: number; anchors_dropped?: number };
  summary: string | null;
  model: string;
  rubric_version: string;
  created_at: string;
}

// ---------------------------------------------------------------------------
// Application outcomes (won-dollar capture for pilot numbers).
// See supabase/migrations/20261223120000_application_outcomes.sql
// ---------------------------------------------------------------------------

export type OutcomeKind = 'won' | 'lost' | 'waitlisted' | 'no_response';

export interface ApplicationOutcome {
  id: string;
  user_id: string;
  scholarship_id: string;
  outcome: OutcomeKind;
  /** Amount the student confirmed they won; only set when outcome is 'won'. */
  award_amount_snapshot: number | null;
  reported_at: string;
  created_at: string;
  updated_at: string;
}
