import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

async function verifyRazorpaySignature(payload, signature, secret) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload));
  const expectedHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return expectedHex === signature;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID') ?? '';
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET') ?? '';
    const webhookSecret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET') ?? '';

    if (!razorpayKeyId || !razorpayKeySecret) {
      return new Response(
        JSON.stringify({
          error: 'Payment gateway secrets are not configured on Supabase Edge Functions yet.',
          code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
        }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);

    // 1. Optional Razorpay Webhook verification
    const webhookSig = req.headers.get('x-razorpay-signature');
    if (webhookSig && webhookSecret) {
      const rawBody = await req.text();
      const valid = await verifyRazorpaySignature(rawBody, webhookSig, webhookSecret);
      if (!valid) {
        return new Response(JSON.stringify({ error: 'Invalid webhook signature.' }), { status: 400 });
      }
      const event = JSON.parse(rawBody);
      const linkEntity = event?.payload?.payment_link?.entity;
      const paymentEntity = event?.payload?.payment?.entity;
      const userId = linkEntity?.notes?.user_id;
      if (event?.event === 'payment_link.paid' && userId && linkEntity?.id) {
        await adminClient
          .from('payment_orders')
          .update({
            status: 'paid',
            provider_payment_id: paymentEntity?.id ?? null,
            verified_at: new Date().toISOString(),
          })
          .eq('provider_order_id', linkEntity.id);

        await adminClient
          .from('subscriptions')
          .update({
            plan: 'pro',
            status: 'active',
            started_at: new Date().toISOString(),
            expires_at: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
          })
          .eq('user_id', userId);
      }
      return new Response(JSON.stringify({ received: true }), { status: 200 });
    }

    // 2. Authenticated user polling/verifying their pending Razorpay payment link
    const authHeader = req.headers.get('Authorization') ?? '';
    const anonClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userError } = await anonClient.auth.getUser();
    if (userError || !userData?.user) {
      return new Response(
        JSON.stringify({ error: 'Authentication required.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const orderId = String(body?.orderId || '').trim();
    if (!orderId) {
      return new Response(
        JSON.stringify({ error: 'orderId is required.' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const { data: orderRow, error: orderErr } = await adminClient
      .from('payment_orders')
      .select('*')
      .eq('id', orderId)
      .eq('user_id', userData.user.id)
      .single();

    if (orderErr || !orderRow?.provider_order_id) {
      return new Response(
        JSON.stringify({ error: 'Payment order not found.' }),
        { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const authBasic = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    const rzpRes = await fetch(`https://api.razorpay.com/v1/payment_links/${orderRow.provider_order_id}`, {
      headers: { Authorization: `Basic ${authBasic}` },
    });
    const rzpData = await rzpRes.json();

    if (!rzpRes.ok) {
      return new Response(
        JSON.stringify({ error: rzpData?.error?.description || 'Failed to verify payment with Razorpay.' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    if (rzpData.status === 'paid' && Number(rzpData.amount_paid) >= 2000) {
      const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
      await adminClient
        .from('payment_orders')
        .update({
          status: 'paid',
          provider_payment_id: rzpData?.payments?.[0]?.payment_id ?? orderRow.provider_payment_id,
          verified_at: new Date().toISOString(),
        })
        .eq('id', orderRow.id);

      await adminClient
        .from('subscriptions')
        .update({
          plan: 'pro',
          status: 'active',
          started_at: new Date().toISOString(),
          expires_at: expiresAt,
        })
        .eq('user_id', userData.user.id);

      return new Response(
        JSON.stringify({ verified: true, plan: 'pro', status: 'active', expires_at: expiresAt }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ verified: false, gatewayStatus: rzpData.status || 'created' }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Unexpected verification error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
