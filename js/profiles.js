/* Local identity selection, independent of future sign-in providers. */
const Profiles = (() => {
  let profiles = [];
  const overrideKey = id => `wordstar:user:${id}:profile`;

  function validate(raw) {
    if (!Array.isArray(raw?.users) || !raw.users.length) throw new Error('Profiles must contain a non-empty users list.');
    const ids = new Set();
    return raw.users.map(user => {
      if (typeof user?.id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(user.id) || ids.has(user.id)) throw new Error('Each user needs a unique lowercase ID.');
      if (typeof user.display_name !== 'string' || !user.display_name.trim()) throw new Error('Each user needs a display name.');
      if (user.year_group != null && (!Number.isInteger(user.year_group) || user.year_group < 1 || user.year_group > 6)) throw new Error('Year group must be 1?6 or null.');
      if (user.avatar != null && (typeof user.avatar !== 'string' || !user.avatar.trim() || user.avatar.length > 16)) throw new Error('Avatar must be a short picture such as an emoji.');
      ids.add(user.id);
      return {id: user.id, display_name: user.display_name.trim(), year_group: user.year_group ?? null,
        avatar: user.avatar?.trim() || null, settings: user.settings || {}};
    });
  }

  async function load() {
    let response = await fetch('users/profiles.yaml', {cache: 'no-store'});
    if (response.status === 404) response = await fetch('users/profiles.example.yaml', {cache: 'no-store'});
    if (!response.ok) throw new Error('Could not load local user profiles.');
    profiles = validate(jsyaml.load(await response.text()));
    profiles.forEach(profile => {
      try {
        const saved = JSON.parse(localStorage.getItem(overrideKey(profile.id)) || 'null');
        if (saved && (saved.year_group === null || Number.isInteger(saved.year_group) && saved.year_group >= 1 && saved.year_group <= 6)) profile.year_group = saved.year_group;
      } catch { /* Keep valid YAML defaults if local overrides are damaged. */ }
    });
    return profiles;
  }

  function setYearGroup(profile, year) {
    if (year !== null && (!Number.isInteger(year) || year < 1 || year > 6)) throw new Error('Invalid year group.');
    localStorage.setItem(overrideKey(profile.id), JSON.stringify({year_group: year}));
    profile.year_group = year;
  }

  return {load, validate, setYearGroup};
})();
