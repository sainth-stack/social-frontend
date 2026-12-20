import assert from 'node:assert/strict';
import { remoteWinsDeletion } from './syncPolicy';

assert.equal(remoteWinsDeletion('2026-12-20T10:00:00Z', '2026-12-20T11:00:00Z'), false);
assert.equal(remoteWinsDeletion('2026-12-20T11:00:00Z', '2026-12-20T11:00:00Z'), false);
assert.equal(remoteWinsDeletion('2026-12-20T12:00:00Z', '2026-12-20T11:00:00Z'), true);
assert.equal(remoteWinsDeletion('invalid', '2026-12-20T11:00:00Z'), false);
assert.equal(remoteWinsDeletion('2026-12-20T12:00:00Z', null), false);
console.log('sync deletion policy tests passed');