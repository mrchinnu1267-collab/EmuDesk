import React, { useMemo, useRef, useState } from 'react';
import { Copy, Download, Upload, ExternalLink, Plus, Trash2, Check, Edit3 } from 'lucide-react';
import {
  OUTREACH_STATUSES,
  SPONSOR_PACKAGES,
  buildOutreachEmailDraft,
  deleteOutreachProspect,
  exportOutreachReportCsv,
  getOutreachSummaryReport,
  importProspectsFromPreview,
  loadOutreachProspects,
  previewProspectCsvImport,
  toApprovedSponsorCampaign,
  updateOutreachStatus,
  upsertOutreachProspect,
} from '../../services/monetization/sponsor-outreach-service.js';
import { openSafeExternalUrl } from '../../services/monetization/url-validator.js';
import SponsoredDisclosure from './SponsoredDisclosure.jsx';

const EMPTY_FORM = {
  id: '',
  companyName: '',
  industry: '',
  officialWebsite: '',
  contactChannel: '',
  contactPerson: '',
  relevance: '',
  status: 'not_contacted',
  packageType: 'about_page',
  startDate: '',
  endDate: '',
  logoUrl: '',
  description: '',
  approved: false,
  enabled: false,
};

export default function SponsorOutreachPanel({ isDev = false, onProspectsChanged = null }) {
  const [prospects, setProspects] = useState(() => loadOutreachProspects());
  const [filterStatus, setFilterStatus] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formErrors, setFormErrors] = useState([]);
  const [copyFeedback, setCopyFeedback] = useState(null); // { id, ok, message }
  const [previewDraft, setPreviewDraft] = useState(null); // { id, companyName, text }
  const [csvPreview, setCsvPreview] = useState(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [importResult, setImportResult] = useState(null);
  const fileInputRef = useRef(null);

  const summary = useMemo(
    () => getOutreachSummaryReport({ prospects, isDev }),
    [prospects, isDev]
  );

  const visibleProspects = useMemo(() => {
    if (filterStatus === 'all') return prospects;
    return prospects.filter((p) => p.status === filterStatus);
  }, [prospects, filterStatus]);

  const notifyChange = (next) => {
    setProspects(next);
    if (typeof onProspectsChanged === 'function') onProspectsChanged(next);
  };

  const handleSave = (e) => {
    e.preventDefault();
    const res = upsertOutreachProspect(form, prospects);
    if (!res.ok) {
      setFormErrors(res.errors || ['Invalid prospect details.']);
      return;
    }
    setFormErrors([]);
    setForm(EMPTY_FORM);
    setShowForm(false);
    notifyChange(res.prospects);
  };

  const handleEdit = (p) => {
    setForm({ ...EMPTY_FORM, ...p });
    setFormErrors([]);
    setShowForm(true);
  };

  const handleCopyDraft = async (p) => {
    const draft = buildOutreachEmailDraft(p);
    let copied = false;

    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(draft);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied && typeof document !== 'undefined') {
      try {
        const ta = document.createElement('textarea');
        ta.value = draft;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        copied = Boolean(document.execCommand && document.execCommand('copy'));
        document.body.removeChild(ta);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setPreviewDraft(null);
      setCopyFeedback({ id: p.id, ok: true, message: `Copied outreach draft for ${p.companyName}.` });
      setTimeout(() => setCopyFeedback((prev) => (prev?.id === p.id ? null : prev)), 2500);
    } else {
      setCopyFeedback({ id: p.id, ok: false, message: `Clipboard access blocked for ${p.companyName}. Copy manually below.` });
      setPreviewDraft({ id: p.id, companyName: p.companyName, text: draft });
    }
  };

  const handleExportCsv = () => {
    const csv = exportOutreachReportCsv({ prospects, isDev });
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `emudesk-sponsor-outreach-${isDev ? 'dev' : 'prod'}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportResult(null);
    try {
      const text = await file.text();
      setCsvPreview({ fileName: file.name, ...previewProspectCsvImport(text, prospects) });
    } catch (err) {
      setCsvPreview({
        fileName: file.name,
        ok: false,
        error: err?.message || 'Failed to read CSV file.',
        totalRows: 0,
        rows: [],
        validCount: 0,
        duplicateCount: 0,
        invalidCount: 0,
      });
    }
  };

  const handleConfirmCsvImport = () => {
    if (!csvPreview) return;
    const res = importProspectsFromPreview(csvPreview, prospects, { skipDuplicates });
    setImportResult(res);
    if (res.ok) {
      notifyChange(res.prospects);
      setCsvPreview(null);
    }
  };

  return (
    <section className="panel">
      <div className="panel-head">
        <div>
          <h2>Sponsor Outreach &amp; Campaign Manager</h2>
          <p>
            Track genuine sponsor prospects, manual outreach status, package tiers, and approved campaigns.
            Unapproved or expired campaigns are never activated, and emails are never sent automatically.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept=".csv,text/csv"
            style={{ display: 'none' }}
            onChange={handleCsvFileSelected}
          />
          <button
            type="button"
            className="secondary-btn"
            style={{ height: 30, padding: '0 10px', fontSize: 11 }}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={12} />
            Import CSV
          </button>
          <button
            type="button"
            className="secondary-btn"
            style={{ height: 30, padding: '0 10px', fontSize: 11 }}
            onClick={handleExportCsv}
          >
            <Download size={12} />
            Export CSV
          </button>
          <button
            type="button"
            className="primary-btn"
            style={{ height: 30, padding: '0 12px', fontSize: 11 }}
            onClick={() => {
              setForm(EMPTY_FORM);
              setFormErrors([]);
              setShowForm((prev) => !prev);
            }}
          >
            <Plus size={12} />
            {showForm ? 'Close Form' : 'Add Prospect'}
          </button>
        </div>
      </div>

      {/* SUMMARY METRICS */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(128,128,128,0.24)' }}>
          <div style={{ fontSize: 10.5, opacity: 0.72 }}>Total Prospects</div>
          <strong style={{ fontSize: 16 }}>{summary.totalProspects}</strong>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(128,128,128,0.24)' }}>
          <div style={{ fontSize: 10.5, opacity: 0.72 }}>Active Campaigns</div>
          <strong style={{ fontSize: 16 }}>{summary.activeCampaigns}</strong>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(128,128,128,0.24)' }}>
          <div style={{ fontSize: 10.5, opacity: 0.72 }}>Campaign Impressions</div>
          <strong style={{ fontSize: 16 }}>{summary.totalImpressions}</strong>
        </div>
        <div style={{ padding: '10px 12px', borderRadius: 8, border: '1px solid rgba(128,128,128,0.24)' }}>
          <div style={{ fontSize: 10.5, opacity: 0.72 }}>Campaign Clicks</div>
          <strong style={{ fontSize: 16 }}>{summary.totalClicks}</strong>
        </div>
      </div>

      {/* CSV IMPORT PREVIEW */}
      {csvPreview && (
        <div
          style={{
            display: 'grid',
            gap: 10,
            padding: 14,
            marginBottom: 14,
            borderRadius: 8,
            border: '1px dashed rgba(128,128,128,0.45)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <strong style={{ fontSize: 12.5 }}>CSV Import Preview — {csvPreview.fileName}</strong>
            <span style={{ fontSize: 11, opacity: 0.8 }}>
              Total: {csvPreview.totalRows} · Ready: {csvPreview.validCount} · Duplicates: {csvPreview.duplicateCount} · Invalid: {csvPreview.invalidCount}
            </span>
          </div>

          {!csvPreview.ok ? (
            <div style={{ fontSize: 11.5, color: '#dc2626' }}>{csvPreview.error}</div>
          ) : (
            <>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5 }}>
                <input
                  type="checkbox"
                  checked={skipDuplicates}
                  onChange={(e) => setSkipDuplicates(e.target.checked)}
                />
                Skip duplicate companies (matched by normalized company name or HTTPS website)
              </label>

              <div style={{ maxHeight: 200, overflowY: 'auto', display: 'grid', gap: 4, fontSize: 11 }}>
                {csvPreview.rows.map((r) => (
                  <div
                    key={r.rowNumber}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                      padding: '4px 8px',
                      borderRadius: 6,
                      border: '1px solid rgba(128,128,128,0.2)',
                    }}
                  >
                    <span style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
                      #{r.rowNumber} <strong>{r.companyName}</strong> ({r.officialWebsite})
                    </span>
                    <span
                      style={{
                        flexShrink: 0,
                        color: !r.valid ? '#dc2626' : r.duplicate ? '#d97706' : '#16a34a',
                      }}
                    >
                      {!r.valid ? `Invalid: ${r.errors.join(', ')}` : r.duplicate ? 'Duplicate' : 'Ready (Not contacted)'}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {csvPreview.ok && (
              <button
                type="button"
                className="primary-btn"
                style={{ height: 30, padding: '0 12px', fontSize: 11.5 }}
                disabled={csvPreview.validCount === 0 && (skipDuplicates || csvPreview.duplicateCount === 0)}
                onClick={handleConfirmCsvImport}
              >
                Confirm Import (Not contacted)
              </button>
            )}
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 30, padding: '0 12px', fontSize: 11.5 }}
              onClick={() => setCsvPreview(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* CSV IMPORT RESULT SUMMARY */}
      {importResult && (
        <div
          role="status"
          style={{
            padding: '10px 12px',
            marginBottom: 14,
            borderRadius: 8,
            border: '1px solid rgba(128,128,128,0.28)',
            fontSize: 11.5,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <span>
            {importResult.ok
              ? `Import complete — Total rows: ${importResult.totalRows} · Successfully imported: ${importResult.importedCount} · Duplicates skipped: ${importResult.duplicatesSkipped} · Invalid rows: ${importResult.invalidCount}`
              : `Import failed: ${importResult.error}`}
          </span>
          <button
            type="button"
            className="secondary-btn"
            style={{ height: 24, padding: '0 8px', fontSize: 10.5 }}
            onClick={() => setImportResult(null)}
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ADD / EDIT FORM */}
      {showForm && (
        <form
          onSubmit={handleSave}
          style={{
            display: 'grid',
            gap: 10,
            padding: 14,
            marginBottom: 14,
            borderRadius: 8,
            border: '1px dashed rgba(128,128,128,0.4)',
          }}
        >
          <strong style={{ fontSize: 12.5 }}>{form.id ? 'Edit Sponsor Prospect' : 'New Sponsor Prospect'}</strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
            <input
              type="text"
              placeholder="Company name *"
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
              required
            />
            <input
              type="text"
              placeholder="Industry (e.g. Gaming Peripherals)"
              value={form.industry}
              onChange={(e) => setForm({ ...form, industry: e.target.value })}
            />
            <input
              type="url"
              placeholder="Official website (https://...) *"
              value={form.officialWebsite}
              onChange={(e) => setForm({ ...form, officialWebsite: e.target.value })}
              required
            />
            <input
              type="text"
              placeholder="Public contact channel (email / URL)"
              value={form.contactChannel}
              onChange={(e) => setForm({ ...form, contactChannel: e.target.value })}
            />
            <input
              type="text"
              placeholder="Verified contact person (optional)"
              value={form.contactPerson}
              onChange={(e) => setForm({ ...form, contactPerson: e.target.value })}
            />
            <input
              type="text"
              placeholder="Sponsorship relevance"
              value={form.relevance}
              onChange={(e) => setForm({ ...form, relevance: e.target.value })}
            />
            <select
              value={form.packageType}
              onChange={(e) => setForm({ ...form, packageType: e.target.value })}
            >
              {SPONSOR_PACKAGES.map((pkg) => (
                <option key={pkg.id} value={pkg.id}>
                  {pkg.label}
                </option>
              ))}
            </select>
            <select
              value={form.status}
              onChange={(e) => {
                const status = e.target.value;
                setForm({
                  ...form,
                  status,
                  approved: status === 'approved' ? form.approved : false,
                  enabled: status === 'approved' ? form.enabled : false,
                });
              }}
            >
              {OUTREACH_STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              title="Campaign start date"
              value={form.startDate}
              onChange={(e) => setForm({ ...form, startDate: e.target.value })}
            />
            <input
              type="date"
              title="Campaign end date"
              value={form.endDate}
              onChange={(e) => setForm({ ...form, endDate: e.target.value })}
            />
            <input
              type="text"
              placeholder="Approved logo URL (./ or https://)"
              value={form.logoUrl}
              onChange={(e) => setForm({ ...form, logoUrl: e.target.value })}
            />
            <input
              type="text"
              placeholder="Approved campaign description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>

          <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 11.5 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: form.status === 'approved' ? 1 : 0.55 }}>
              <input
                type="checkbox"
                disabled={form.status !== 'approved'}
                checked={Boolean(form.approved)}
                onChange={(e) => setForm({ ...form, approved: e.target.checked, enabled: e.target.checked ? form.enabled : false })}
              />
              Signed Agreement &amp; Approved
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: form.approved ? 1 : 0.55 }}>
              <input
                type="checkbox"
                disabled={!form.approved}
                checked={Boolean(form.enabled)}
                onChange={(e) => setForm({ ...form, enabled: e.target.checked })}
              />
              Enable Active Campaign
            </label>
          </div>

          {formErrors.length > 0 && (
            <div style={{ fontSize: 11, color: '#ef4444' }}>{formErrors.join(' ')}</div>
          )}

          <div style={{ display: 'flex', gap: 8 }}>
            <button type="submit" className="primary-btn" style={{ height: 30, padding: '0 14px', fontSize: 11.5 }}>
              Save Prospect
            </button>
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 30, padding: '0 12px', fontSize: 11.5 }}
              onClick={() => setShowForm(false)}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* FILTER BAR */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
          <button
            type="button"
            className={filterStatus === 'all' ? 'primary-btn' : 'secondary-btn'}
            style={{ height: 26, padding: '0 10px', fontSize: 11 }}
            onClick={() => setFilterStatus('all')}
          >
            All ({prospects.length})
          </button>
          {OUTREACH_STATUSES.map((s) => (
            <button
              key={s.id}
              type="button"
              className={filterStatus === s.id ? 'primary-btn' : 'secondary-btn'}
              style={{ height: 26, padding: '0 10px', fontSize: 11 }}
              onClick={() => setFilterStatus(s.id)}
            >
              {s.label} ({summary.byStatus[s.id] || 0})
            </button>
          ))}
        </div>
      </div>

      {/* PROSPECTS LIST */}
      {visibleProspects.length === 0 ? (
        <div className="empty-state" style={{ padding: '18px 14px' }}>
          <span>
            No sponsor prospects recorded{filterStatus !== 'all' ? ' in this status' : ''}. Add genuine verified prospects manually.
          </span>
        </div>
      ) : (
        <div style={{ display: 'grid', gap: 8 }}>
          {visibleProspects.map((p) => {
            const activeCampaign = toApprovedSponsorCampaign(p);
            const perf = summary.perfById.get(p.id) || { impressions: 0, clicks: 0, ctrPercent: 0 };
            const pkgLabel = SPONSOR_PACKAGES.find((x) => x.id === p.packageType)?.label || p.packageType;

            return (
              <div
                key={p.id}
                style={{
                  padding: '10px 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(128,128,128,0.26)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  flexWrap: 'wrap',
                }}
              >
                <div style={{ display: 'grid', gap: 3, flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: 12.5 }}>{p.companyName}</strong>
                    {p.industry && <span style={{ fontSize: 10.5, opacity: 0.72 }}>· {p.industry}</span>}
                    <span className="pill-badge" style={{ fontSize: 10 }}>{pkgLabel}</span>
                    {activeCampaign && <SponsoredDisclosure label="Sponsored · Active" />}
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.78 }}>
                    {p.contactChannel ? `Channel: ${p.contactChannel}` : 'No contact channel recorded'}
                    {p.contactPerson ? ` · Contact: ${p.contactPerson}` : ''}
                    {p.startDate || p.endDate ? ` · Window: ${p.startDate || '?'} → ${p.endDate || '?'}` : ''}
                  </div>
                  <div style={{ fontSize: 10.5, opacity: 0.7 }}>
                    Metrics: {perf.impressions} impressions · {perf.clicks} clicks · {perf.ctrPercent}% CTR
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <select
                    aria-label={`Outreach status for ${p.companyName}`}
                    value={p.status}
                    style={{ height: 28, fontSize: 11 }}
                    onChange={(e) => {
                      const res = updateOutreachStatus(p.id, e.target.value, prospects);
                      if (res.ok) notifyChange(res.prospects);
                    }}
                  >
                    {OUTREACH_STATUSES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    className="secondary-btn"
                    title="Copy outreach email draft (manual send)"
                    style={{ height: 28, padding: '0 8px', fontSize: 11 }}
                    onClick={() => handleCopyDraft(p)}
                  >
                    {copyFeedback?.id === p.id && copyFeedback.ok ? <Check size={12} /> : <Copy size={12} />}
                    {copyFeedback?.id === p.id ? (copyFeedback.ok ? 'Copied' : 'Copy failed') : 'Draft'}
                  </button>

                  <button
                    type="button"
                    className="secondary-btn"
                    title="Open official HTTPS website"
                    style={{ height: 28, padding: '0 8px', fontSize: 11 }}
                    onClick={() => openSafeExternalUrl(p.officialWebsite)}
                  >
                    <ExternalLink size={12} />
                  </button>

                  <button
                    type="button"
                    className="secondary-btn"
                    title="Edit prospect"
                    style={{ height: 28, padding: '0 8px', fontSize: 11 }}
                    onClick={() => handleEdit(p)}
                  >
                    <Edit3 size={12} />
                  </button>

                  <button
                    type="button"
                    className="secondary-btn"
                    title="Delete prospect"
                    style={{ height: 28, padding: '0 8px', fontSize: 11 }}
                    onClick={() => notifyChange(deleteOutreachProspect(p.id, prospects))}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {copyFeedback && (
        <div
          role="status"
          style={{
            marginTop: 10,
            fontSize: 11,
            color: copyFeedback.ok ? '#16a34a' : '#dc2626',
          }}
        >
          {copyFeedback.message}
        </div>
      )}

      {previewDraft && (
        <div
          style={{
            marginTop: 10,
            padding: 10,
            borderRadius: 8,
            border: '1px dashed rgba(128,128,128,0.4)',
            display: 'grid',
            gap: 6,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 11 }}>
            <strong>Manual Email Draft — {previewDraft.companyName}</strong>
            <button
              type="button"
              className="secondary-btn"
              style={{ height: 24, padding: '0 8px', fontSize: 10.5 }}
              onClick={() => setPreviewDraft(null)}
            >
              Close
            </button>
          </div>
          <textarea
            readOnly
            rows={7}
            value={previewDraft.text}
            style={{ width: '100%', fontSize: 11, fontFamily: 'inherit', resize: 'vertical' }}
          />
        </div>
      )}
    </section>
  );
}
