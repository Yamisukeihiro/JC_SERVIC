import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parsePromotionStats} from '../src/projects/catalogue/domain/promotionStats.ts';
const id='test',base={promotionId:id,basis:'verified_gross_before_refunds',requests:2,orders:1,lines:1,units:2,revenue:4800,savings:1200,coveredLines:0,coveredRevenue:0,coveredCost:0,coveredMargin:null,grossMargin:null};
test('sales confirmed and gross margin unknown until complete evidence',()=>{assert.equal(parsePromotionStats(base,id).grossMargin,null);const x={...base,coveredLines:1,coveredRevenue:4800,coveredCost:5000,coveredMargin:-200,grossMargin:-200};assert.equal(parsePromotionStats(x,id).grossMargin,-200)});
test('reject inconsistent figures and wrong campaign',()=>{for(const v of [{...base,orders:3},{...base,grossMargin:0},{...base,coveredLines:2},{...base,revenue:-1},{...base,promotionId:'other'}])assert.throws(()=>parsePromotionStats(v,id))});
