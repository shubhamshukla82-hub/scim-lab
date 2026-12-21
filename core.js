/* SCIM Lab core: validate SCIM 2.0 User resources (RFC 7643), map HR records to SCIM,
 * and turn two versions of a user into a PatchOp request (RFC 7644). Browser or Node. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.ScimLab = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const CORE = 'urn:ietf:params:scim:schemas:core:2.0:User';
  const ENT = 'urn:ietf:params:scim:schemas:extension:enterprise:2.0:User';
  const PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp';
  const MULTI = ['emails', 'phoneNumbers', 'addresses', 'groups', 'roles', 'entitlements', 'ims', 'photos', 'x509Certificates'];
  const READONLY = ['id', 'meta', 'groups'];
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  // Returns { errors: [...], warnings: [...] } with JSON-path-like locations.
  function validateUser(u, { forCreate = true } = {}) {
    const errors = [], warnings = [];
    const err = (path, msg) => errors.push({ path, msg });
    const warn = (path, msg) => warnings.push({ path, msg });
    if (!u || typeof u !== 'object' || Array.isArray(u)) return { errors: [{ path: '$', msg: 'Body must be a JSON object' }], warnings };

    if (!Array.isArray(u.schemas)) err('schemas', 'Required array of schema URIs');
    else {
      if (!u.schemas.includes(CORE)) err('schemas', 'Must include ' + CORE);
      if (u[ENT] && !u.schemas.includes(ENT)) err('schemas', 'Enterprise extension is present but its URI is missing from schemas');
      for (const s of u.schemas) if (s !== CORE && s !== ENT && !u[s]) warn('schemas', 'Schema "' + s + '" is listed but has no attributes');
    }
    if (typeof u.userName !== 'string' || !u.userName.trim()) err('userName', 'Required, non-empty string');
    if (forCreate) for (const k of READONLY) if (k in u) warn(k, '"' + k + '" is set by the service provider and is ignored on create');
    if ('active' in u && typeof u.active !== 'boolean') err('active', 'Must be a boolean, not ' + JSON.stringify(u.active));
    if (u.name && typeof u.name !== 'object') err('name', 'Must be a complex object');
    if (u.name && !u.name.givenName && !u.name.familyName && !u.name.formatted) warn('name', 'Has no givenName, familyName or formatted');

    for (const k of MULTI) {
      if (!(k in u)) continue;
      if (!Array.isArray(u[k])) { err(k, 'Multi-valued attribute must be an array'); continue; }
      const primaries = u[k].filter(v => v && v.primary === true).length;
      if (primaries > 1) err(k, 'At most one value may have primary: true (found ' + primaries + ')');
      u[k].forEach((v, i) => {
        if (!v || typeof v !== 'object') return err(k + '[' + i + ']', 'Each value must be an object');
        if (k !== 'addresses' && v.value === undefined) err(k + '[' + i + '].value', 'Missing "value"');
        if ('primary' in v && typeof v.primary !== 'boolean') err(k + '[' + i + '].primary', 'Must be a boolean');
        if (k === 'emails' && typeof v.value === 'string' && !EMAIL_RE.test(v.value)) err(k + '[' + i + '].value', 'Not a valid email address');
      });
    }
    if (Array.isArray(u.emails) && !u.emails.length) warn('emails', 'Empty array; most identity providers expect at least one email');
    if (!u.emails) warn('emails', 'No emails; many apps match users by email');
    if (!u.externalId) warn('externalId', 'No externalId; the IdP\'s own id makes reconciliation safer');

    const ent = u[ENT];
    if (ent) {
      if (typeof ent !== 'object') err(ENT, 'Must be an object');
      else if (ent.manager && typeof ent.manager !== 'object') err(ENT + '.manager', 'Must be an object with "value" (the manager\'s id)');
    }
    return { errors, warnings };
  }

  function setPath(obj, path, val) {
    const keys = path.split('.');
    let o = obj;
    keys.slice(0, -1).forEach(k => { o = o[k] = o[k] || {}; });
    o[keys[keys.length - 1]] = val;
  }
  function getPath(obj, path) { return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }

  // Mapping: { "<scim target>": "<source field>" | { from, transform } }.
  // Targets: userName, externalId, active, displayName, title, name.givenName, emails.work,
  //          phoneNumbers.mobile, enterprise.employeeNumber|department|costCenter|organization|division|manager
  const TRANSFORMS = {
    lower: v => String(v).toLowerCase(),
    trim: v => String(v).trim(),
    activeFromStatus: v => ['active', 'on leave', 'notice period'].includes(String(v).toLowerCase()),
    string: v => String(v)
  };
  function mapRecord(rec, mapping) {
    const u = { schemas: [CORE] };
    const ent = {};
    for (const [target, spec] of Object.entries(mapping)) {
      const from = typeof spec === 'string' ? spec : spec.from;
      let v = getPath(rec, from);
      if (v === undefined || v === null || v === '') continue;
      if (spec.transform) {
        const t = TRANSFORMS[spec.transform];
        if (!t) throw new Error('Unknown transform: ' + spec.transform);
        v = t(v);
      }
      const [head, sub] = target.split('.');
      if (head === 'emails' || head === 'phoneNumbers') {
        u[head] = u[head] || [];
        u[head].push({ value: v, type: sub, primary: u[head].length === 0 });
      } else if (head === 'enterprise') {
        if (sub === 'manager') ent.manager = { value: String(v) }; else ent[sub] = v;
      } else setPath(u, target, v);
    }
    if (Object.keys(ent).length) { u.schemas.push(ENT); u[ENT] = ent; }
    return u;
  }

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  // Minimal, readable PatchOp: replace changed attributes, add new ones, remove dropped ones.
  function diffToPatch(before, after) {
    const ops = [];
    const keys = new Set([...Object.keys(before || {}), ...Object.keys(after || {})]);
    for (const k of keys) {
      if (['schemas', 'id', 'meta'].includes(k)) continue;
      const a = before[k], b = after[k];
      if (same(a, b)) continue;
      if (b === undefined) { ops.push({ op: 'remove', path: k }); continue; }
      if (a === undefined) { ops.push({ op: 'add', path: k, value: b }); continue; }
      if (b && typeof b === 'object' && !Array.isArray(b) && a && typeof a === 'object' && !Array.isArray(a)) {
        const sub = new Set([...Object.keys(a), ...Object.keys(b)]);
        for (const s of sub) {
          if (same(a[s], b[s])) continue;
          const path = k.startsWith('urn:') ? k + ':' + s : k + '.' + s;
          if (b[s] === undefined) ops.push({ op: 'remove', path });
          else ops.push({ op: a[s] === undefined ? 'add' : 'replace', path, value: b[s] });
        }
      } else ops.push({ op: 'replace', path: k, value: b });
    }
    return { schemas: [PATCH], Operations: ops };
  }

  return { validateUser, mapRecord, diffToPatch, TRANSFORMS, CORE, ENT, PATCH };
});
