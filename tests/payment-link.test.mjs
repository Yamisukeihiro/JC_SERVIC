import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validCheckoutUrl,isPaymentToken,parsePaymentStatus,encodeProof} from '../src/domain/paymentLink.ts';
test('strict hosted URL and token checks',()=>{
 assert.ok(validCheckoutUrl('https://app.paydunya.com/sandbox-checkout/invoice/test_CI'));
 assert.ok(validCheckoutUrl('https://checkout.yengapay.com/123/test_CI'));
 for(const url of ['http://app.paydunya.com/checkout/invoice/x','https://app.paydunya.com.evil.test/checkout/invoice/x','https://app.paydunya.com@evil.test/checkout/invoice/x','https://app.paydunya.com/checkout/invoice/x?redirect=evil','javascript:alert(1)'])assert.equal(validCheckoutUrl(url),false);
 assert.ok(isPaymentToken('a'.repeat(64)));assert.ok(!isPaymentToken('a'.repeat(63)));
});
test('status hides checkout after proof and rejects arbitrary URLs',()=>{
 const status={amount:3000,currency:'XOF',reference:'12345678',expiresAt:'2026-12-08T12:00:00Z',proofSubmitted:false,checkoutUrl:'https://app.paydunya.com/sandbox-checkout/invoice/test_CI'};
 assert.deepEqual(parsePaymentStatus(status),status);
 assert.throws(()=>parsePaymentStatus({...status,proofSubmitted:true}));
 assert.throws(()=>parsePaymentStatus({...status,checkoutUrl:'https://evil.test'}));
 assert.equal(parsePaymentStatus({...status,proofSubmitted:true,checkoutUrl:null}).proofSubmitted,true);
});
test('image only, bounded upload',async()=>{
 const png=new File([Uint8Array.from([137,80,78,71,13,10,26,10])],'ci.png',{type:'image/png'});
 assert.equal((await encodeProof(png)).base64,'iVBORw0KGgo=');
 await assert.rejects(()=>encodeProof(new File(['<script>evil</script>'],'ci.png',{type:'image/png'})));
 await assert.rejects(()=>encodeProof(new File([new Uint8Array(524289)],'big.png',{type:'image/png'})));
});
