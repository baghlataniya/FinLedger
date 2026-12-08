import {test} from 'node:test';
import assert from 'node:assert/strict';
import {adminOnly,reviewStatus} from '../src/admin.js';
test('review decisions map to valid transitions',()=>{assert.equal(reviewStatus('approve'),'pending');assert.equal(reviewStatus('reject'),'rejected');assert.equal(reviewStatus('completed'),null);});
test('customer cannot access administrator routes',async()=>{let status;await adminOnly({query:async()=>({rows:[{role:'customer'}]})})({user:'user_demo'},{status(n){status=n;return this},json(){}},()=>assert.fail());assert.equal(status,403);});
test('administrator passes authorization',async()=>{let passed=false;await adminOnly({query:async()=>({rows:[{role:'admin'}]})})({user:'user_admin'},{},()=>{passed=true});assert.ok(passed);});
