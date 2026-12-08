import test from 'node:test';
import assert from 'node:assert/strict';
import {validTransfer} from '../src/validate.js';
test('valid transfer',()=>assert.equal(validTransfer({sender:'alice',recipient:'bob',amount:2500},'demo'),true));
test('invalid amounts and same wallet',()=>{for(const amount of [0,-1,1.5,NaN])assert.equal(validTransfer({sender:'alice',recipient:'bob',amount},'demo'),false);assert.equal(validTransfer({sender:'alice',recipient:'alice',amount:1},'demo'),false);});
