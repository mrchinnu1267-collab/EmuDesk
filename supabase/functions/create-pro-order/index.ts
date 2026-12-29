import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const PRO_AMOUNT_PAISE = 2000; // ₹20.00 INR/month
const PRO_CURRENCY = 'INR';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const razorpayKeyId = Deno.env.get('RAZORPAY_KEY_ID') ?? '';
    const razorpayKeySecret = Deno.env.get('RAZORPAY_KEY_SECRET') ?? '';

    if (!razorpayKeyId || !razorpayKeySecret) {
      return new Response(
        JSON.stringify({
          error: 'Payment gateway secrets (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET) are not configured on Supabase Edge Functions yet.',
          code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
        }),
        { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const authHeader = req.headers.get('Authorization') ?? '';
    const anonClient = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: userData, error: userError } = await anonClient.auth.getUser();
    if (userError || !userData?.user) {
      return new Response(
        JSON.stringify({ error: 'Authentication required before starting checkout.' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const body = await req.json().catch(() => ({}));
    const paymentMethod = body?.paymentMethod === 'card' ? 'card' : 'upi';

    const authBasic = btoa(`${razorpayKeyId}:${razorpayKeySecret}`);
    const linkRes = await fetch('https://api.razorpay.com/v1/payment_links', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${authBasic}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: PRO_AMOUNT_PAISE,
        currency: PRO_CURRENCY,
        description: 'EmuDesk Premium (Pro) — 1 Month (Adsless, 6-Hr Limit, Super Fast)',
        customer: {
          email: userData.user.email,
        },
        notify: { sms: false, email: true },
        notes: {
          user_id: userData.user.id,
          plan: 'pro',
          payment_method: paymentMethod,
        },
      }),
    });

    const linkData = await linkRes.json();
    if (!linkRes.ok || !linkData?.short_url) {
      return new Response(
        JSON.stringify({ error: linkData?.error?.description || 'Could not create Razorpay payment link.' }),
        { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: orderRow, error: insertError } = await adminClient
      .from('payment_orders')
      .insert({
        user_id: userData.user.id,
        provider: 'razorpay',
        provider_order_id: linkData.id,
        plan: 'pro',
        amount_paise: PRO_AMOUNT_PAISE,
        currency: PRO_CURRENCY,
        payment_method: paymentMethod,
        status: 'pending',
        checkout_url: linkData.short_url,
      })
      .select('id, provider_order_id, amount_paise, currency, payment_method, status, checkout_url, created_at')
      .single();

    if (insertError) {
      return new Response(
        JSON.stringify({ error: insertError.message }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    return new Response(
      JSON.stringify({ order: orderRow, checkoutUrl: linkData.short_url }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Unexpected checkout error.' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
