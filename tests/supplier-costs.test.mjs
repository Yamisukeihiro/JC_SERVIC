import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseCostReport,validAllocation} from '../src/manager/supplierCosts.ts';
const item='00000000-0000-4000-8000-000000000001',expense='00000000-0000-4000-8000-000000000002',allocation='00000000-0000-4000-8000-000000000003';
const evidence={expenseId:expense,allocationId:allocation,revision:1,amount:1800,expenseVoided:false};
const report={itemId:item,productName:'Netflix',duration:'1 mois',quantity:1,revenue:3000,allocatedCost:1800,invalidAllocations:0,complete:true,grossMargin:1200,evidence:[evidence]};
test('rapport complet ou incomplet, marge négative autorisée',()=>{assert.deepEqual(parseCostReport(report,item),report);assert.equal(parseCostReport({...report,complete:false,grossMargin:null},item).grossMargin,null);assert.equal(parseCostReport({...report,revenue:1000,grossMargin:-800},item).grossMargin,-800)});
test('refuse doubles affectations, montant divergent, item différent et marge non attestée',()=>{for(const x of [{...report,evidence:[evidence,evidence]},{...report,allocatedCost:0},{...report,grossMargin:0},{...report,complete:false},{...report,evidence:[{...evidence,expenseVoided:true}]},{...report,itemId:expense}])assert.throws(()=>parseCostReport(x,item));assert.ok(validAllocation('0'));assert.ok(validAllocation('1800'));assert.ok(!validAllocation('-1'));assert.ok(!validAllocation('1e3'));assert.ok(!validAllocation('2147483648'))});
