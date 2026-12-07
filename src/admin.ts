import { supabase } from './supabase';

export type IdeaItem = {
  id: number;
  name: string;
  label: string;
  grp: string;
  modes: 'dine_in' | 'takeout' | 'both';
  why: string | null;
  status: 'suggested' | 'approved' | 'rejected';
  tag_id: string | null;
  people: number;
  people_latest: number;
};

export type TagRun = {
  id: number;
  status: 'ok' | 'failed' | 'skipped';
  trigger: 'schedule' | 'admin';
  period: string;
  finished_at: string | null;
  notes_read: number;
  matched: number;
  new_ideas: number;
  newly_suggested: number;
  input_tokens: number | null;
  output_tokens: number | null;
  error: string | null;
};

export type QualityMonth = { month: string; yes: number; mixed: number; no: number; tables: number };

export type Health = {
  ran_at: string;
  ok: boolean;
  problems: string[];
  info: { claude_key?: boolean; email?: boolean; google_key?: boolean; db_mb?: number; search_limit_hits?: number; admin_phones?: number };
  alerted_by: string | null;
  trigger: string;
};

export type Overview = {
  tags: { last_run: TagRun | null; running: boolean; next_run: string; items: IdeaItem[]; collecting: number };
  quality: {
    months: QualityMonth[];
    all: { yes: number; mixed: number; no: number; unanswered: number };
    samples_left_out: number;
  };
  health: Health | null;
  last_scheduled_check: string | null;
  last_keepalive: string | null;
};

const plain = (m: string | undefined, fallback: string) =>
  !m || /fetch|network|Failed/i.test(m) ? fallback : m.endsWith('.') ? m : `${m}.`;

export async function isAdmin(): Promise<boolean> {
  const { data, error } = await supabase.rpc('is_admin');
  return !error && data === true;
}

export async function loadOverview(): Promise<Overview> {
  const { data, error } = await supabase.rpc('admin_overview');
  if (error) throw new Error(plain(error.message, "We couldn't load the admin page. Check your connection and try again."));
  return data as Overview;
}

export async function decideTag(id: number, decision: 'approve' | 'reject' | 'undo', name?: string) {
  const { data, error } = await supabase.rpc('admin_decide_tag', { p_id: id, p_decision: decision, p_name: name ?? null });
  if (error) throw new Error(plain(error.message, "That didn't save. Check your connection and try again."));
  return data as { status: string; tag_id: string | null };
}

async function job<T>(action: string, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke('admin-jobs', { body: { action } });
  if (error) {
    let text = '';
    try { text = (await (error as { context?: Response }).context?.json())?.error ?? ''; } catch { /* ignore */ }
    throw new Error(plain(text, fallback));
  }
  return data as T;
}

export async function runTagJob() {
  const r = await job<{ ok: boolean; error?: string }>('tags', "The tag job didn't start. Try again.");
  if (!r.ok) throw new Error(plain(r.error, "The tag job didn't start. Try again."));
}

export function runCheck() {
  return job<{ ok: boolean; problems: string[] }>('check', "The check didn't run. Try again.");
}

export async function sendTestAlert() {
  const r = await job<{ ok: boolean; pushed: number; mailed: number }>('test-alert', "The test alert didn't send. Try again.");
  return r;
}

export type TagSuggestion = { feedback_id: string; tag_id: string; place_name: string | null; mode: 'dine_in' | 'takeout' };

export async function myTagSuggestions(): Promise<TagSuggestion[]> {
  const { data, error } = await supabase.rpc('my_tag_suggestions');
  return error ? [] : (data ?? []) as TagSuggestion[];
}

export async function answerTagSuggestion(s: TagSuggestion, add: boolean) {
  const { error } = await supabase.rpc('answer_tag_suggestion', { p_feedback: s.feedback_id, p_tag: s.tag_id, p_add: add });
  if (error) throw new Error("That didn't save. Try again.");
}
