import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Crown,
  ExternalLink,
  Lock,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  SUPPORTED_PAYMENT_METHODS,
  getMyPaymentOrders,
  openSafeCheckoutUrl,
  startProCheckout,
  subscribePaymentUpdates,
  verifyProCheckoutSession,
} from '../services/paymentService.js';

function formatLimitLabel(limitSeconds) {
  const hours = Math.round((Number(limitSeconds) || 7200) / 3600);
  return `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}

export default function UpgradePage({
  auth,
  isPremium,
  superFastEnabled,
  onToggleSuperFast,
  appTimer,
  onOpenLogin,
  onBackOverview,
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [verifyingPayment, setVerifyingPayment] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState('upi');
  const [pendingOrder, setPendingOrder] = useState(null);
  const [orders, setOrders] = useState([]);
  const [statusMessage, setStatusMessage] = useState('');
  const [errorMessage, setErrorMessage] = useState('');

  const loadOrders = useCallback(async () => {
    if (!auth?.user?.id) {
      setOrders([]);
      return;
    }
    const list = await getMyPaymentOrders(auth.user.id);
    setOrders(list);
    const latestPending = list.find((item) => item.status === 'pending' || item.status === 'created');
    if (latestPending && !pendingOrder) {
      setPendingOrder(latestPending);
    }
  }, [auth?.user?.id, pendingOrder]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  // Real-time listener on payment_orders for instant success/failure detection
  useEffect(() => {
    if (!auth?.user?.id) return undefined;
    return subscribePaymentUpdates(auth.user.id, async (updatedOrder) => {
      await loadOrders();
      if (updatedOrder?.status === 'paid') {
        const ent = await auth.refreshAccountData?.().catch(() => null);
        if (ent?.effective_plan === 'pro') {
          setPendingOrder(null);
          setErrorMessage('');
          setStatusMessage('Payment confirmed! EmuDesk Premium (6-hour limit, Adsless, Super Fast) is now active.');
        }
      } else if (updatedOrder?.status === 'failed' || updatedOrder?.status === 'cancelled') {
        setPendingOrder(null);
        setErrorMessage('Payment failed or was cancelled. Please verify your transaction or try again.');
      }
    });
  }, [auth?.user?.id, auth?.refreshAccountData, loadOrders]);

  // Automatic 5-second background detection while a pending order exists
  const hasPendingOrder = !isPremium && orders.some((o) => o.status === 'pending' || o.status === 'created');
  useEffect(() => {
    if (!auth?.user?.id || !hasPendingOrder) return undefined;

    let cancelled = false;
    const pollPaymentStatus = async () => {
      if (cancelled) return;
      try {
        if (pendingOrder && pendingOrder.provider !== 'upi_direct') {
          await verifyProCheckoutSession(pendingOrder.id).catch(() => null);
        }
        const ent = await auth.refreshAccountData?.().catch(() => null);
        await loadOrders();
        if (!cancelled && ent?.effective_plan === 'pro') {
          setPendingOrder(null);
          setErrorMessage('');
          setStatusMessage('Payment detected! EmuDesk Premium (6-hour limit, Adsless, Super Fast) is now active.');
        }
      } catch {
        // Silent background retry
      }
    };

    const timer = setInterval(pollPaymentStatus, 5000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [auth?.user?.id, auth?.refreshAccountData, hasPendingOrder, pendingOrder, loadOrders]);

  const handleRefreshEntitlement = async () => {
    if (!auth?.user) {
      onOpenLogin?.();
      return;
    }
    setRefreshing(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      await auth.refreshAccountData?.();
      await loadOrders();
      setStatusMessage('Subscription status synced from your EmuDesk account.');
    } catch (err) {
      setErrorMessage(err?.message || 'Could not refresh subscription status.');
    } finally {
      setRefreshing(false);
    }
  };

  const handleStartCheckout = async () => {
    if (!auth?.user) {
      onOpenLogin?.();
      return;
    }
    setPaying(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const result = await startProCheckout({ paymentMethod });
      if (result.order) {
        setPendingOrder(result.order);
      }
      setStatusMessage(
        'Secure ₹20/month checkout opened in your browser. Complete the payment there, then click "Verify & Activate Pro".'
      );
      await loadOrders();
    } catch (err) {
      setErrorMessage(err?.message || 'Could not start ₹20/month payment checkout.');
    } finally {
      setPaying(false);
    }
  };

  const handleVerifyPayment = async () => {
    if (!pendingOrder?.id) return;
    setVerifyingPayment(true);
    setStatusMessage('');
    setErrorMessage('');
    try {
      const result = await verifyProCheckoutSession(pendingOrder.id);
      if (result?.verified) {
        await auth.refreshAccountData?.();
        await loadOrders();
        setPendingOrder(null);
        setStatusMessage('Payment verified! EmuDesk Premium (6-hour limit, Adsless, Super Fast) is now active.');
      } else {
        setStatusMessage(
          `Payment status is "${result?.gatewayStatus || 'pending'}". Complete the ₹20 payment in your browser and verify again.`
        );
      }
    } catch (err) {
      setErrorMessage(err?.message || 'Could not verify payment.');
    } finally {
      setVerifyingPayment(false);
    }
  };

  const activeLimitText = formatLimitLabel(appTimer?.limitSeconds || (isPremium ? 21600 : 7200));

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      <section className="welcome-row">
        <div>
          <span className="pill" style={{ marginBottom: 8, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <Crown size={13} />
            EMUDESK PREMIUM
          </span>
          <h1 style={{ margin: '0 0 6px' }}>
            {isPremium ? 'EmuDesk Premium Active' : 'Upgrade to EmuDesk Premium — Only ₹20/month'}
          </h1>
          <p style={{ margin: 0 }}>
            For just ₹20/month, unlock an adsless workspace, a 6-hour application session limit, and Super Fast turbo mirroring performance.
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            className="secondary-btn"
            onClick={handleRefreshEntitlement}
            disabled={refreshing}
          >
            <RefreshCw size={14} className={refreshing ? 'spin' : ''} />
            {auth?.user ? (refreshing ? 'Checking…' : 'Refresh Plan Status') : 'Sign in to Check Plan'}
          </button>
          <button type="button" className="secondary-btn" onClick={onBackOverview}>
            Back to Overview
          </button>
        </div>
      </section>

      {statusMessage && (
        <div className="panel" style={{ padding: '12px 16px', fontSize: 13 }}>
          {statusMessage}
        </div>
      )}

      {errorMessage && (
        <div
          className="panel"
          style={{
            padding: '12px 16px',
            fontSize: 13,
            borderColor: '#ef4444',
            color: '#ef4444',
          }}
        >
          {errorMessage}
        </div>
      )}

      {/* Current active status summary */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <strong>Current Workspace Entitlement</strong>
            <span>
              {auth?.user
                ? `Signed in as ${auth.user.email}`
                : 'Guest session — sign in to link your EmuDesk Premium plan'}
            </span>
          </div>
          <span className={`pill ${isPremium ? 'good' : ''}`}>
            {isPremium ? 'PREMIUM · PRO' : 'FREE PLAN'}
          </span>
        </div>

        <div
          className="panel-body"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: 12,
          }}
        >
          <div className="panel" style={{ padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
              <ShieldCheck size={16} />
              Advertising Status
            </div>
            <div style={{ marginTop: 6, fontSize: 15, fontWeight: 700 }}>
              {isPremium ? 'Adsless (0 Ads)' : 'Standard (Ads Enabled)'}
            </div>
            <div style={{ marginTop: 4, fontSize: 12, opacity: 0.75 }}>
              {isPremium
                ? 'All dashboard and About page ads are suppressed.'
                : 'Upgrade to remove all in-app advertisements.'}
            </div>
          </div>

          <div className="panel" style={{ padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
              <Clock size={16} />
              Application Time Limit
            </div>
            <div style={{ marginTop: 6, fontSize: 15, fontWeight: 700 }}>
              {activeLimitText}
            </div>
            <div style={{ marginTop: 4, fontSize: 12, opacity: 0.75 }}>
              {isPremium
                ? 'Extended 6-hour whole-application session limit active.'
                : 'Free plan closes automatically after 2 hours.'}
            </div>
          </div>

          <div className="panel" style={{ padding: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13 }}>
              <Zap size={16} />
              Speed Profile
            </div>
            <div style={{ marginTop: 6, fontSize: 15, fontWeight: 700 }}>
              {isPremium && superFastEnabled ? 'Super Fast Active (164 FPS · 24 Mbps)' : 'Normal Speed'}
            </div>
            <div style={{ marginTop: 4, fontSize: 12, opacity: 0.75 }}>
              {isPremium
                ? 'Turbo high-FPS & high-bitrate streaming enabled.'
                : 'Unlock Super Fast mode with EmuDesk Premium.'}
            </div>
          </div>
        </div>
      </section>

      {/* Plan comparison */}
      <section
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
          gap: 16,
        }}
      >
        {/* Free Plan */}
        <div className="panel" style={{ display: 'flex', flexDirection: 'column' }}>
          <div className="panel-head">
            <div>
              <strong>Free (Normal)</strong>
              <span>Core Android mirroring &amp; controls</span>
            </div>
            <span className="pill">₹0 / mo</span>
          </div>
          <div className="panel-body" style={{ display: 'grid', gap: 10, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <CheckCircle2 size={15} />
              Full USB &amp; Virtual Android core features
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <Clock size={15} />
              2-hour application session limit
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <Sparkles size={15} />
              In-app advertisements enabled
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <Zap size={15} />
              Normal streaming speed (standard FPS &amp; bitrate)
            </div>
            <div style={{ marginTop: 'auto', paddingTop: 10 }}>
              <button type="button" className="secondary-btn" disabled style={{ width: '100%', justifyContent: 'center' }}>
                {isPremium ? 'Included in Premium' : 'Current Plan'}
              </button>
            </div>
          </div>
        </div>

        {/* Premium Plan */}
        <div
          className="panel"
          style={{
            display: 'flex',
            flexDirection: 'column',
            borderColor: '#eab308',
          }}
        >
          <div className="panel-head">
            <div>
              <strong style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Crown size={16} />
                EmuDesk Premium (Pro)
              </strong>
              <span>Adsless, 6-hour limit &amp; Super Fast speed</span>
            </div>
            <span className="pill good">Only ₹20 / month</span>
          </div>
          <div className="panel-body" style={{ display: 'grid', gap: 10, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <CheckCircle2 size={15} />
              <strong>1. Adsless Experience:</strong> Zero ads on Dashboard &amp; About pages
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <CheckCircle2 size={15} />
              <strong>2. 6-Hour App Limit:</strong> Extended from 2 hrs to 6 hrs per session
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <CheckCircle2 size={15} />
              <strong>3. Super Fast Mode:</strong> Up to 164 FPS, 24 Mbps low-latency stream &amp; 60 FPS virtual boost
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <CheckCircle2 size={15} />
              Verified per-account entitlement via Supabase
            </div>

            {/* Super Fast control */}
            <div
              className="panel"
              style={{
                padding: 12,
                marginTop: 4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontWeight: 700, fontSize: 13, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Zap size={14} />
                  Super Fast Performance Mode
                </div>
                <div style={{ fontSize: 11.5, opacity: 0.78 }}>
                  {isPremium
                    ? 'Boosts mirroring FPS, stream bitrate (up to 24 Mbps), and virtual frame rate.'
                    : 'Requires active Premium entitlement.'}
                </div>
              </div>

              {isPremium ? (
                <button
                  type="button"
                  className={superFastEnabled ? 'primary-btn' : 'secondary-btn'}
                  onClick={() => onToggleSuperFast?.(!superFastEnabled)}
                >
                  {superFastEnabled ? 'Super Fast: ON' : 'Super Fast: OFF'}
                </button>
              ) : (
                <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Lock size={12} />
                  Locked
                </span>
              )}
            </div>

            {/* Payment selector & checkout */}
            {!isPremium && auth?.user && (
              <div className="panel" style={{ padding: 12, display: 'grid', gap: 8 }}>
                <div style={{ fontWeight: 700, fontSize: 12.5, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CreditCard size={14} />
                  Choose Payment Method (₹20 / month)
                </div>
                <div style={{ display: 'grid', gap: 6 }}>
                  {SUPPORTED_PAYMENT_METHODS.map((method) => (
                    <label
                      key={method.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 8,
                        fontSize: 12.5,
                        cursor: 'pointer',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <input
                          type="radio"
                          name="paymentMethod"
                          value={method.id}
                          checked={paymentMethod === method.id}
                          onChange={() => setPaymentMethod(method.id)}
                        />
                        {method.label}
                      </span>
                      <span className="pill" style={{ fontSize: 10 }}>{method.badge}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}

            <div style={{ marginTop: 'auto', paddingTop: 10, display: 'grid', gap: 8 }}>
              {!auth?.user ? (
                <button
                  type="button"
                  className="primary-btn"
                  style={{ width: '100%', justifyContent: 'center' }}
                  onClick={onOpenLogin}
                >
                  <Crown size={15} />
                  Sign In to Pay ₹20/mo &amp; Upgrade
                </button>
              ) : isPremium ? (
                <button
                  type="button"
                  className="primary-btn"
                  disabled
                  style={{ width: '100%', justifyContent: 'center' }}
                >
                  <CheckCircle2 size={15} />
                  Premium Active on Your Account
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="primary-btn"
                    style={{ width: '100%', justifyContent: 'center' }}
                    onClick={handleStartCheckout}
                    disabled={paying}
                  >
                    <CreditCard size={15} />
                    {paying ? 'Creating ₹20 Checkout…' : 'Pay ₹20/month & Upgrade to Premium'}
                  </button>

                  {pendingOrder && (
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="secondary-btn"
                        style={{ flex: 1, justifyContent: 'center' }}
                        onClick={handleVerifyPayment}
                        disabled={verifyingPayment}
                      >
                        <CheckCircle2 size={14} />
                        {verifyingPayment ? 'Verifying…' : "I've Paid — Verify & Activate"}
                      </button>
                      {pendingOrder.checkout_url && (
                        <button
                          type="button"
                          className="secondary-btn"
                          onClick={() => openSafeCheckoutUrl(pendingOrder.checkout_url).catch(() => {})}
                          title="Reopen HTTPS checkout page in browser"
                        >
                          <ExternalLink size={14} />
                          Reopen Checkout
                        </button>
                      )}
                    </div>
                  )}

                  <span style={{ fontSize: 11.5, opacity: 0.75, textAlign: 'center' }}>
                    Powered by Razorpay over HTTPS with automatic server-side payment verification.
                  </span>
                </>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Recent Payment Orders */}
      {auth?.user && orders.length > 0 && (
        <section className="panel">
          <div className="panel-head">
            <div>
              <strong>Recent Payment Orders</strong>
              <span>
                {hasPendingOrder
                  ? `Listening automatically for ₹20 payment confirmation on ${auth.user.email}…`
                  : `Server-recorded ₹20/month upgrade attempts for ${auth.user.email}`}
              </span>
            </div>
            {hasPendingOrder && (
              <span className="pill" style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <RefreshCw size={11} className="spin" />
                Auto-Detecting
              </span>
            )}
          </div>
          <div className="panel-body" style={{ display: 'grid', gap: 8 }}>
            {orders.map((ord) => (
              <div
                key={ord.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 12.5,
                  padding: '8px 10px',
                  borderRadius: 8,
                  border: '1px solid rgba(128, 128, 128, 0.2)',
                }}
              >
                <div>
                  <strong>₹{Math.round((Number(ord.amount_paise) || 2000) / 100)} INR</strong> ·{' '}
                  {(ord.payment_method || 'upi').toUpperCase()} · {ord.provider_order_id || ord.id.slice(0, 8)}
                </div>
                <span className={`pill ${ord.status === 'paid' ? 'good' : ''}`}>
                  {String(ord.status || 'created').toUpperCase()}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
