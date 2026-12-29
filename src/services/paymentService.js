import { getSupabaseClient } from './supabaseClient.js';
import { PREMIUM_PRICE_INR } from './premium/premium-config.js';

export const PRO_CHECKOUT_AMOUNT_PAISE = PREMIUM_PRICE_INR * 100; // 2000 paise = ₹20
export const SUPPORTED_PAYMENT_METHODS = Object.freeze([
  { id: 'upi', label: 'Razorpay UPI / QR (GPay, PhonePe, Paytm)', badge: 'Auto-Verify' },
  { id: 'card', label: 'Debit / Credit Card & NetBanking', badge: 'INR ₹20' },
]);

export function validateCheckoutUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { ok: false, error: 'Checkout URL is missing.' };
  }
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' || !parsed.hostname) {
      return { ok: false, error: 'Only HTTPS checkout URLs are permitted.' };
    }
    return { ok: true, url: parsed.toString() };
  } catch {
    return { ok: false, error: 'Invalid checkout URL.' };
  }
}

export async function openSafeCheckoutUrl(rawUrl) {
  const checked = validateCheckoutUrl(rawUrl);
  if (!checked.ok) {
    throw new Error(checked.error);
  }
  if (typeof window !== 'undefined' && window.androidDesk?.openExternal) {
    const res = await window.androidDesk.openExternal(checked.url);
    if (res && res.ok === false) {
      throw new Error(res.error || 'Could not open external checkout.');
    }
    return checked.url;
  }
  if (typeof window !== 'undefined' && typeof window.open === 'function') {
    window.open(checked.url, '_blank', 'noopener,noreferrer');
  }
  return checked.url;
}

/**
 * Starts a server-verified ₹20/month Pro checkout session via Supabase Edge Function
 * (`create-pro-order`). Never grants Pro locally on the client.
 */
export async function startProCheckout({ paymentMethod = 'upi' } = {}) {
  const method = SUPPORTED_PAYMENT_METHODS.some((m) => m.id === paymentMethod)
    ? paymentMethod
    : 'upi';

  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase client is not configured.');
  }

  const { data: sessionData } = await client.auth.getSession();
  if (!sessionData?.session?.user) {
    throw new Error('Please sign in to your EmuDesk account before upgrading.');
  }

  const { data, error } = await client.functions.invoke('create-pro-order', {
    body: {
      paymentMethod: method,
      amountPaise: PRO_CHECKOUT_AMOUNT_PAISE,
      currency: 'INR',
      plan: 'pro',
    },
  });

  if (error) {
    const msg = data?.error || error.message || 'Could not start payment checkout.';
    if (data?.code === 'PAYMENT_GATEWAY_NOT_CONFIGURED' || /not configured/i.test(msg)) {
      const err = new Error('Razorpay checkout keys (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on Supabase Edge Functions yet.');
      err.code = 'PAYMENT_GATEWAY_NOT_CONFIGURED';
      throw err;
    }
    throw new Error(msg);
  }

  const checked = validateCheckoutUrl(data?.checkoutUrl);
  if (!checked.ok) {
    throw new Error(checked.error);
  }

  await openSafeCheckoutUrl(checked.url);
  return {
    order: data.order || null,
    checkoutUrl: checked.url,
    amountInr: PREMIUM_PRICE_INR,
    paymentMethod: method,
  };
}

/**
 * Polls server-side `verify-pro-payment` Edge Function to confirm payment & activate Pro.
 */
export async function verifyProCheckoutSession(orderId) {
  if (!orderId) {
    throw new Error('No active payment order to verify.');
  }
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase client is not configured.');
  }

  const { data, error } = await client.functions.invoke('verify-pro-payment', {
    body: { orderId },
  });

  if (error) {
    throw new Error(data?.error || error.message || 'Payment verification failed.');
  }
  return data;
}

/**
 * Lists the authenticated user's own payment orders (read-only via RLS).
 */
export async function getMyPaymentOrders(userId) {
  const client = getSupabaseClient();
  if (!client || !userId) return [];

  const { data, error } = await client
    .from('payment_orders')
    .select('id, provider, provider_order_id, provider_payment_id, amount_paise, currency, payment_method, status, checkout_url, created_at, verified_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(10);

  if (error) {
    return [];
  }
  return Array.isArray(data) ? data : [];
}

/**
 * Subscribes to real-time changes on the authenticated user's payment_orders rows
 * so EmuDesk automatically detects payment success or failure without manual refresh.
 */
export function subscribePaymentUpdates(userId, onOrderChange) {
  const client = getSupabaseClient();
  if (!client || !userId || typeof client.channel !== 'function' || typeof onOrderChange !== 'function') {
    return () => {};
  }

  const channel = client
    .channel(`payment-orders-${userId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'payment_orders',
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        onOrderChange(payload?.new || null, payload?.eventType || 'UPDATE');
      }
    )
    .subscribe();

  return () => {
    client.removeChannel?.(channel);
  };
}
