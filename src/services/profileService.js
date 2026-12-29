import { getSupabaseClient } from './supabaseClient.js';

export async function getMyProfile(userId) {
  const client = getSupabaseClient();
  if (!client || !userId) return null;

  const { data, error } = await client
    .from('profiles')
    .select('id, display_name, email, avatar_url, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (error) throw new Error(error.message || 'Failed to load user profile.');
  return data || null;
}

export async function updateMyProfile(userId, patch = {}) {
  const client = getSupabaseClient();
  if (!client || !userId) throw new Error('Not authenticated.');

  const allowedPatch = {};
  if (typeof patch.display_name === 'string') {
    allowedPatch.display_name = patch.display_name.trim().slice(0, 60);
  }
  if (typeof patch.avatar_url === 'string' || patch.avatar_url === null) {
    allowedPatch.avatar_url = patch.avatar_url;
  }

  const { data, error } = await client
    .from('profiles')
    .update(allowedPatch)
    .eq('id', userId)
    .select('id, display_name, email, avatar_url, created_at, updated_at')
    .single();

  if (error) throw new Error(error.message || 'Failed to update profile.');
  return data;
}
