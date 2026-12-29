import { getSupabaseClient } from './supabaseClient.js';

export const DEFAULT_FREE_ENTITLEMENT = Object.freeze({
  effective_plan: 'free',
  raw_plan: 'free',
  status: 'active',
  expires_at: null,
  daily_limit_seconds: 7200,
  ads_enabled: true,
});

export async function getMySubscription(userId) {
  const client = getSupabaseClient();
  if (!client || !userId) return null;

  const { data, error } = await client
    .from('subscriptions')
    .select('id, user_id, plan, status, started_at, expires_at, created_at, updated_at')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) throw new Error(error.message || 'Failed to load subscription.');
  return data || null;
}

/**
 * Fetches trusted server-side entitlement from public.get_my_entitlement().
 * Expiry and plan limits are always enforced by PostgreSQL, never by frontend state.
 */
export async function getMyEntitlement() {
  const client = getSupabaseClient();
  if (!client) return { ...DEFAULT_FREE_ENTITLEMENT };

  const { data, error } = await client.rpc('get_my_entitlement');
  if (error) throw new Error(error.message || 'Failed to verify subscription entitlement.');

  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return { ...DEFAULT_FREE_ENTITLEMENT };

  return {
    effective_plan: row.effective_plan === 'pro' ? 'pro' : 'free',
    raw_plan: row.raw_plan || 'free',
    status: row.status || 'active',
    expires_at: row.expires_at || null,
    daily_limit_seconds: Number(row.daily_limit_seconds) || 7200,
    ads_enabled: Boolean(row.ads_enabled),
  };
}
