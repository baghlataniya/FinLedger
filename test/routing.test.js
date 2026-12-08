import test from 'node:test';
import assert from 'node:assert/strict';
import {chooseProvider,risk} from '../src/operations.js';
test('routing prefers lower cost and skips open circuits',()=>{const a={latency:30,failures:0,openUntil:0},b={latency:80,failures:0,openUntil:0};assert.equal(chooseProvider([a,b],100),a);a.failures=1;assert.equal(chooseProvider([a,b],100),b);a.openUntil=200;b.openUntil=200;assert.equal(chooseProvider([a,b],100),undefined);});
test('risk thresholds in paise',()=>{assert.equal(risk(50000),0);assert.equal(risk(50001),50);assert.equal(risk(500000),50);assert.equal(risk(500001),100);});
