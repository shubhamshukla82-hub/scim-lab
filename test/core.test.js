const test = require('node:test');
const assert = require('node:assert');
const S = require('../core.js');

const good = {
  schemas: [S.CORE, S.ENT],
  userName: 'asha.rao@example.com',
  externalId: 'E-1001',
  active: true,
  name: { givenName: 'Asha', familyName: 'Rao' },
  emails: [{ value: 'asha.rao@example.com', type: 'work', primary: true }],
  [S.ENT]: { department: 'Finance', manager: { value: 'E-0900' } }
};

test('valid user passes with no errors', () => {
  const r = S.validateUser(good);
  assert.deepEqual(r.errors, []);
});

test('missing core schema and userName are errors', () => {
  const r = S.validateUser({ schemas: [], active: 'yes' });
  const paths = r.errors.map(e => e.path);
  assert.ok(paths.includes('schemas') && paths.includes('userName') && paths.includes('active'));
});

test('two primary emails is an error', () => {
  const u = { ...good, emails: [{ value: 'a@example.com', primary: true }, { value: 'b@example.com', primary: true }] };
  assert.ok(S.validateUser(u).errors.some(e => /At most one/.test(e.msg)));
});

test('enterprise data without its schema URI is an error', () => {
  const u = { ...good, schemas: [S.CORE] };
  assert.ok(S.validateUser(u).errors.some(e => /Enterprise/.test(e.msg)));
});

test('read-only attributes warn on create', () => {
  assert.ok(S.validateUser({ ...good, id: 'x' }).warnings.some(w => w.path === 'id'));
});

test('maps an HR record into SCIM with the enterprise extension', () => {
  const rec = { emp_id: 'E-7', work_email: 'Dev.K@Example.com ', first: 'Dev', status: 'On Leave', dept: 'Ops', mgr: 'E-1' };
  const u = S.mapRecord(rec, {
    userName: { from: 'work_email', transform: 'lower' },
    externalId: 'emp_id',
    'name.givenName': 'first',
    'emails.work': { from: 'work_email', transform: 'trim' },
    active: { from: 'status', transform: 'activeFromStatus' },
    'enterprise.department': 'dept',
    'enterprise.manager': 'mgr'
  });
  assert.equal(u.userName, 'dev.k@example.com ');
  assert.equal(u.active, true);
  assert.deepEqual(u.emails, [{ value: 'Dev.K@Example.com', type: 'work', primary: true }]);
  assert.deepEqual(u[S.ENT], { department: 'Ops', manager: { value: 'E-1' } });
  assert.ok(u.schemas.includes(S.ENT));
});

test('unknown transform throws', () => {
  assert.throws(() => S.mapRecord({ a: 1 }, { userName: { from: 'a', transform: 'nope' } }));
});

test('diffToPatch produces replace, add and remove operations', () => {
  const after = JSON.parse(JSON.stringify(good));
  after.active = false;
  after.title = 'Lead';
  after[S.ENT].department = 'Risk';
  delete after.externalId;
  const p = S.diffToPatch(good, after);
  assert.deepEqual(p.schemas, [S.PATCH]);
  const byPath = Object.fromEntries(p.Operations.map(o => [o.path, o]));
  assert.equal(byPath.active.op, 'replace');
  assert.equal(byPath.title.op, 'add');
  assert.equal(byPath.externalId.op, 'remove');
  assert.equal(byPath[S.ENT + ':department'].value, 'Risk');
});

test('identical users produce no operations', () => {
  assert.equal(S.diffToPatch(good, JSON.parse(JSON.stringify(good))).Operations.length, 0);
});
