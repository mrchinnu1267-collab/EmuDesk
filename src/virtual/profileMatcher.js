/**
 * Matches a launched Android package name to an appropriate control profile while
 * honoring explicit manual overrides for that game and preventing cross-game HUD leakage.
 */
export function findMatchingControlProfile(pkg, profiles = [], manualOverrides = null) {
  if (!pkg || !Array.isArray(profiles) || !profiles.length) return null;
  const lower = String(pkg).trim().toLowerCase();
  if (!lower) return null;

  const overrideId = manualOverrides && typeof manualOverrides === 'object' ? manualOverrides[lower] : '';
  if (overrideId) {
    const overrideProfile = profiles.find(p => p.id === overrideId);
    if (overrideProfile) {
      const boundPkg = String(overrideProfile.packageName || '').trim().toLowerCase();
      if (!boundPkg || boundPkg === lower) {
        return overrideProfile;
      }
    }
  }

  const exactMatches = profiles.filter(p => String(p.packageName || '').trim().toLowerCase() === lower);
  if (exactMatches.length) {
    const customExact = exactMatches.find(p => !String(p.id || '').startsWith('preset-'));
    return customExact || exactMatches[0];
  }

  if (lower === 'com.garena.game.ffi' || lower.includes('freefire')) {
    return (
      profiles.find(
        p =>
          p.id === 'preset-freefire-hud' ||
          p.id === 'preset-freefire' ||
          String(p.packageName || '').trim().toLowerCase().includes('freefire')
      ) || null
    );
  }
  return null;
}

export function resolveLaunchProfileSelection(pkg, profiles = [], { currentProfile = null, manualOverrides = null } = {}) {
  const matched = findMatchingControlProfile(pkg, profiles, manualOverrides);
  if (matched) {
    return { profileId: matched.id, profile: matched, mode: 'play', matched: true };
  }
  const lower = String(pkg || '').trim().toLowerCase();
  const currentBound = String(currentProfile?.packageName || '').trim().toLowerCase();
  if (currentBound && currentBound !== lower) {
    const generic = profiles.find(p => !String(p.packageName || '').trim()) || null;
    return {
      profileId: generic ? generic.id : '',
      profile: generic,
      mode: 'off',
      matched: false
    };
  }
  return {
    profileId: currentProfile?.id || '',
    profile: currentProfile || null,
    mode: 'off',
    matched: false
  };
}
