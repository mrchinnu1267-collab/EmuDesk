import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PRO_CHECKOUT_AMOUNT_PAISE,
  SUPPORTED_PAYMENT_METHODS,
  subscribePaymentUpdates,
  validateCheckoutUrl,
} from '../src/services/paymentService.js';

test('Pro checkout amount is strictly 2000 paise (₹20 INR)', () => {
  assert.equal(PRO_CHECKOUT_AMOUNT_PAISE, 2000);
});

test('Supported payment methods use Razorpay UPI and Card/NetBanking', () => {
  const ids = SUPPORTED_PAYMENT_METHODS.map((m) => m.id);
  assert.deepEqual(ids, ['upi', 'card']);
});

test('validateCheckoutUrl accepts strict HTTPS URLs and rejects HTTP/javascript/invalid URLs', () => {
  assert.equal(validateCheckoutUrl('https://rzp.io/i/example123').ok, true);
  assert.equal(validateCheckoutUrl('http://rzp.io/i/example123').ok, false);
  assert.equal(validateCheckoutUrl('javascript:alert(1)').ok, false);
  assert.equal(validateCheckoutUrl('').ok, false);
  assert.equal(validateCheckoutUrl('not-a-url').ok, false);
});

test('subscribePaymentUpdates returns a safe unsubscribe function when unauthenticated', () => {
  const unsub = subscribePaymentUpdates(null, () => {});
  assert.equal(typeof unsub, 'function');
  unsub();
});
