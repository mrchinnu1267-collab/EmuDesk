import { getSupabaseClient } from './supabaseClient.js';

export async function getTodayUsage(userId, usageDate = new Date().toISOString().slice(0, 10)) {
  const client = getSupabaseClient();
  if (!client || !userId) return null;

  const { data, error } = await client
    .from('daily_usage')
    .select('id, user_id, usage_date, active_seconds, created_at, updated_at')
    .eq('user_id', userId)
    .eq('usage_date', usageDate)
    .maybeSingle();

  if (error) throw new Error(error.message || 'Failed to load daily usage.');
  return data || { user_id: userId, usage_date: usageDate, active_seconds: 0 };
}

export async function getRecentUsage(userId, limit = 7) {
  const client = getSupabaseClient();
  if (!client || !userId) return [];

  const { data, error } = await client
    .from('daily_usage')
    .select('id, user_id, usage_date, active_seconds, created_at, updated_at')
    .eq('user_id', userId)
    .order('usage_date', { ascending: false })
    .limit(limit);

  if (error) throw new Error(error.message || 'Failed to load recent usage.');
  return Array.isArray(data) ? data : [];
}
