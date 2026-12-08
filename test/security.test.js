import {test} from 'node:test';
import assert from 'node:assert/strict';
import {hashPassword,verifyPassword,token,authenticate} from '../src/security.js';
test('password hashing',()=>{const h=hashPassword('example-password');assert(verifyPassword('example-password',h));assert(!verifyPassword('wrong',h));});
test('signed token and tampering',()=>{process.env.JWT_SECRET='x'.repeat(32);const t=token('user_test');let passed=false;authenticate({get:()=>`Bearer ${t}`},{status(){throw Error('unexpected rejection')}},()=>{passed=true});assert(passed);let status;authenticate({get:()=>`Bearer ${t}x`},{status(n){status=n;return this},json(){}},()=>assert.fail());assert.equal(status,401);});
