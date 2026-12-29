import { getCampaignPerformanceSummary } from './monetization-analytics.js';
import { isValidLogoUrl, validateSponsorCampaign } from './sponsor-service.js';
import { isValidHttpsUrl } from './url-validator.js';

const STORAGE_KEY = 'desk.sponsorOutreachProspects';

export const OUTREACH_STATUSES = Object.freeze([
  { id: 'not_contacted', label: 'Not contacted' },
  { id: 'contacted', label: 'Contacted' },
  { id: 'response_received', label: 'Response received' },
  { id: 'discussion_ongoing', label: 'Discussion ongoing' },
  { id: 'agreement_pending', label: 'Agreement pending' },
  { id: 'approved', label: 'Approved' },
  { id: 'rejected', label: 'Rejected' },
]);

export const SPONSOR_PACKAGES = Object.freeze([
  { id: 'dashboard', label: 'Dashboard sponsorship' },
  { id: 'about_page', label: 'About-page sponsorship' },
  { id: 'campaign', label: 'Campaign sponsorship' },
  { id: 'custom', label: 'Custom partnership' },
]);

const VALID_STATUS_IDS = new Set(OUTREACH_STATUSES.map((s) => s.id));
const VALID_PACKAGE_IDS = new Set(SPONSOR_PACKAGES.map((p) => p.id));

function csvEscape(val) {
  const str = String(val ?? '');
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function loadOutreachProspects() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOutreachProspects(prospects) {
  const list = Array.isArray(prospects) ? prospects : [];
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
  return list;
}

export function validateOutreachProspect(prospect) {
  const errors = [];
  if (!prospect || typeof prospect !== 'object') {
    return { valid: false, errors: ['Invalid prospect record.'] };
  }
  if (typeof prospect.companyName !== 'string' || !prospect.companyName.trim()) {
    errors.push('Company name is required.');
  }
  if (!isValidHttpsUrl(prospect.officialWebsite)) {
    errors.push('Official website must be a valid https:// URL.');
  }
  if (prospect.status && !VALID_STATUS_IDS.has(prospect.status)) {
    errors.push('Invalid outreach status.');
  }
  if (prospect.packageType && !VALID_PACKAGE_IDS.has(prospect.packageType)) {
    errors.push('Invalid sponsorship package.');
  }
  if (prospect.logoUrl && !isValidLogoUrl(prospect.logoUrl)) {
    errors.push('Creative logo URL must be a relative ./ path or https:// URL.');
  }

  const startMs = prospect.startDate ? Date.parse(`${prospect.startDate}T00:00:00Z`) : null;
  const endMs = prospect.endDate ? Date.parse(`${prospect.endDate}T23:59:59Z`) : null;
  if (prospect.startDate && !Number.isFinite(startMs)) errors.push('Invalid campaign start date.');
  if (prospect.endDate && !Number.isFinite(endMs)) errors.push('Invalid campaign end date.');
  if (Number.isFinite(startMs) && Number.isFinite(endMs) && startMs > endMs) {
    errors.push('Campaign start date cannot be after end date.');
  }

  if (prospect.approved && prospect.status !== 'approved') {
    errors.push('Campaign cannot be marked approved until outreach status is Approved.');
  }

  return { valid: errors.length === 0, errors };
}

export function upsertOutreachProspect(prospect, existingList = loadOutreachProspects()) {
  const check = validateOutreachProspect(prospect);
  if (!check.valid) {
    return { ok: false, errors: check.errors, prospects: existingList };
  }

  const cleanId =
    (typeof prospect.id === 'string' && prospect.id.trim().replace(/[^a-zA-Z0-9_-]/g, '_')) ||
    `sponsor_${Date.now().toString(36)}`;

  const record = {
    id: cleanId,
    companyName: prospect.companyName.trim(),
    industry: String(prospect.industry || '').trim(),
    officialWebsite: new URL(prospect.officialWebsite.trim()).toString(),
    contactChannel: String(prospect.contactChannel || '').trim(),
    contactPerson: String(prospect.contactPerson || '').trim(),
    relevance: String(prospect.relevance || '').trim(),
    status: VALID_STATUS_IDS.has(prospect.status) ? prospect.status : 'not_contacted',
    packageType: VALID_PACKAGE_IDS.has(prospect.packageType) ? prospect.packageType : 'about_page',
    startDate: String(prospect.startDate || '').trim(),
    endDate: String(prospect.endDate || '').trim(),
    logoUrl: String(prospect.logoUrl || '').trim(),
    description: String(prospect.description || '').trim(),
    approved: Boolean(prospect.approved && prospect.status === 'approved'),
    enabled: Boolean(prospect.enabled && prospect.approved && prospect.status === 'approved'),
    updatedAt: new Date().toISOString(),
  };

  const idx = existingList.findIndex((p) => p.id === cleanId);
  const next = idx >= 0
    ? existingList.map((p, i) => (i === idx ? record : p))
    : [record, ...existingList];

  saveOutreachProspects(next);
  return { ok: true, record, prospects: next };
}

export function updateOutreachStatus(id, nextStatus, existingList = loadOutreachProspects()) {
  if (!VALID_STATUS_IDS.has(nextStatus)) {
    return { ok: false, error: 'Invalid outreach status.', prospects: existingList };
  }
  const next = existingList.map((p) => {
    if (p.id !== id) return p;
    const stillApproved = nextStatus === 'approved' ? Boolean(p.approved) : false;
    return {
      ...p,
      status: nextStatus,
      approved: stillApproved,
      enabled: stillApproved ? Boolean(p.enabled) : false,
      updatedAt: new Date().toISOString(),
    };
  });
  saveOutreachProspects(next);
  return { ok: true, prospects: next };
}

export function deleteOutreachProspect(id, existingList = loadOutreachProspects()) {
  const next = existingList.filter((p) => p.id !== id);
  saveOutreachProspects(next);
  return next;
}

export function toApprovedSponsorCampaign(prospect, now = new Date()) {
  if (!prospect || prospect.status !== 'approved' || !prospect.approved || !prospect.enabled) {
    return null;
  }
  const candidate = {
    id: prospect.id,
    name: prospect.companyName,
    logoUrl: prospect.logoUrl || '',
    description: prospect.description || prospect.relevance || `${prospect.companyName} — Official Partner`,
    websiteUrl: prospect.officialWebsite,
    startDate: prospect.startDate || undefined,
    endDate: prospect.endDate || undefined,
    enabled: true,
    approved: true,
    priority: prospect.packageType === 'campaign' ? 12 : prospect.packageType === 'dashboard' ? 8 : 4,
  };
  if (!validateSponsorCampaign(candidate)) return null;

  const nowMs = now instanceof Date ? now.getTime() : Date.parse(now);
  const startMs = candidate.startDate ? Date.parse(`${candidate.startDate}T00:00:00Z`) : null;
  const endMs = candidate.endDate ? Date.parse(`${candidate.endDate}T23:59:59Z`) : null;
  if (Number.isFinite(startMs) && nowMs < startMs) return null;
  if (Number.isFinite(endMs) && nowMs > endMs) return null;

  return candidate;
}

export function buildOutreachEmailDraft(prospect) {
  const company = prospect?.companyName || '[Partner Name]';
  const contact = prospect?.contactPerson ? `Hi ${prospect.contactPerson},` : `Hi ${company} Partnerships Team,`;
  const pkgLabel = SPONSOR_PACKAGES.find((p) => p.id === prospect?.packageType)?.label || 'Sponsorship';

  return [
    `Subject: Partnership Opportunity: Sponsor EmuDesk (${pkgLabel})`,
    '',
    contact,
    '',
    `I'm reaching out from Chinnu Technologies, creator of EmuDesk — a free Windows 10/11 desktop application for Android USB screen mirroring, ADB/Fastboot debugging, and desktop keyboard/mouse gaming controls, available on the Microsoft Store (https://apps.microsoft.com/detail/9NDZ7GL76591) and at https://emudesk.pages.dev.`,
    '',
    `EmuDesk remains 100% free without paywalls or intrusive popups. We partner with relevant technology and gaming brands through clearly labeled, non-intrusive "Sponsored" placements (${pkgLabel}) with strict HTTPS links and privacy-safe aggregate reporting.`,
    '',
    prospect?.relevance ? `Why ${company}: ${prospect.relevance}` : '',
    '',
    `If you'd like to explore a pilot campaign, I'd be glad to share available dates and placement details.`,
    '',
    'Best regards,',
    'Chinnu Technologies',
    'https://emudesk.pages.dev',
  ]
    .filter((line, idx, arr) => !(line === '' && arr[idx - 1] === ''))
    .join('\n');
}

export function getOutreachSummaryReport({
  prospects = loadOutreachProspects(),
  isDev = false,
  now = new Date(),
} = {}) {
  const byStatus = {};
  for (const s of OUTREACH_STATUSES) byStatus[s.id] = 0;

  let activeCampaigns = 0;
  for (const p of prospects) {
    if (byStatus[p.status] !== undefined) byStatus[p.status] += 1;
    if (toApprovedSponsorCampaign(p, now)) activeCampaigns += 1;
  }

  const perfRows = getCampaignPerformanceSummary({ isDev });
  const perfById = new Map(perfRows.map((r) => [r.campaignId, r]));

  let totalImpressions = 0;
  let totalClicks = 0;
  for (const r of perfRows) {
    totalImpressions += r.impressions;
    totalClicks += r.clicks;
  }

  return {
    totalProspects: prospects.length,
    byStatus,
    activeCampaigns,
    totalImpressions,
    totalClicks,
    perfById,
  };
}

export function exportOutreachReportCsv({
  prospects = loadOutreachProspects(),
  isDev = false,
  now = new Date(),
} = {}) {
  const summary = getOutreachSummaryReport({ prospects, isDev, now });
  const header = [
    'id',
    'company_name',
    'industry',
    'official_website',
    'contact_channel',
    'contact_person',
    'status',
    'package',
    'approved',
    'active_campaign',
    'start_date',
    'end_date',
    'impressions',
    'clicks',
    'ctr_percent',
  ].join(',');

  const lines = prospects.map((p) => {
    const perf = summary.perfById.get(p.id) || { impressions: 0, clicks: 0, ctrPercent: 0 };
    const isActive = Boolean(toApprovedSponsorCampaign(p, now));
    return [
      csvEscape(p.id),
      csvEscape(p.companyName),
      csvEscape(p.industry),
      csvEscape(p.officialWebsite),
      csvEscape(p.contactChannel),
      csvEscape(p.contactPerson),
      csvEscape(p.status),
      csvEscape(p.packageType),
      csvEscape(p.approved),
      csvEscape(isActive),
      csvEscape(p.startDate),
      csvEscape(p.endDate),
      csvEscape(perf.impressions),
      csvEscape(perf.clicks),
      csvEscape(perf.ctrPercent),
    ].join(',');
  });

  return [header, ...lines].join('\n');
}

export function parseCsvText(rawText) {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'CSV file is empty.', headers: [], rows: [] };
  }

  const text = rawText.replace(/^\uFEFF/, '');
  const matrix = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      matrix.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      matrix.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    return { ok: false, error: 'Malformed CSV: unclosed quoted field.', headers: [], rows: [] };
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    matrix.push(row);
  }

  const nonEmpty = matrix.filter((r) => r.some((cell) => String(cell).trim() !== ''));
  if (nonEmpty.length === 0) {
    return { ok: false, error: 'CSV file is empty.', headers: [], rows: [] };
  }

  const headers = nonEmpty[0].map((h) => String(h).trim().toLowerCase());
  const dataRows = nonEmpty.slice(1);
  if (dataRows.length === 0) {
    return { ok: false, error: 'CSV file contains headers only and no prospect rows.', headers, rows: [] };
  }

  return { ok: true, headers, rows: dataRows };
}

export function normalizeCompanyName(name) {
  return String(name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeWebsiteUrl(rawUrl) {
  if (!isValidHttpsUrl(rawUrl)) return '';
  const parsed = new URL(rawUrl.trim());
  const cleanPath = parsed.pathname.replace(/\/+$/, '').toLowerCase();
  return `${parsed.origin.toLowerCase()}${cleanPath}`;
}

function mapPackageFromCsv(rawPackage) {
  const val = String(rawPackage || '').trim().toLowerCase();
  if (val.includes('dashboard')) return 'dashboard';
  if (val.includes('campaign')) return 'campaign';
  if (val.includes('custom')) return 'custom';
  if (val.includes('about')) return 'about_page';
  return 'about_page';
}

export function previewProspectCsvImport(csvText, existingProspects = loadOutreachProspects()) {
  const parsed = parseCsvText(csvText);
  if (!parsed.ok) {
    return {
      ok: false,
      error: parsed.error,
      totalRows: 0,
      rows: [],
      validCount: 0,
      duplicateCount: 0,
      invalidCount: 0,
    };
  }

  const { headers, rows } = parsed;
  const colIndex = (names) => {
    for (const n of names) {
      const idx = headers.indexOf(n);
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const nameIdx = colIndex(['company_name', 'company', 'name']);
  const webIdx = colIndex(['official_website', 'website', 'website_url']);
  if (nameIdx < 0 || webIdx < 0) {
    return {
      ok: false,
      error: 'CSV must include "company_name" and "official_website" columns.',
      totalRows: rows.length,
      rows: [],
      validCount: 0,
      duplicateCount: 0,
      invalidCount: rows.length,
    };
  }

  const industryIdx = colIndex(['product_category', 'industry', 'category']);
  const relevanceIdx = colIndex(['relevance_to_emudesk', 'relevance']);
  const contactIdx = colIndex(['verified_public_contact_channel', 'contact_channel', 'contact']);
  const personIdx = colIndex(['contact_person']);
  const pkgIdx = colIndex(['potential_sponsorship_opportunity', 'package', 'package_type']);

  const seenNames = new Set(existingProspects.map((p) => normalizeCompanyName(p.companyName)).filter(Boolean));
  const seenUrls = new Set(existingProspects.map((p) => normalizeWebsiteUrl(p.officialWebsite)).filter(Boolean));

  const previewRows = [];
  let validCount = 0;
  let duplicateCount = 0;
  let invalidCount = 0;

  rows.forEach((cells, idx) => {
    const get = (col) => (col >= 0 && col < cells.length ? String(cells[col] || '').trim() : '');
    const companyName = get(nameIdx);
    const officialWebsite = get(webIdx);
    const industry = get(industryIdx);
    const relevance = get(relevanceIdx);
    const contactChannel = get(contactIdx);
    const contactPerson = get(personIdx);
    const packageType = mapPackageFromCsv(get(pkgIdx));

    const errors = [];
    if (!companyName) errors.push('Missing company_name');
    if (!isValidHttpsUrl(officialWebsite)) errors.push('Invalid or non-HTTPS official_website');

    const normName = normalizeCompanyName(companyName);
    const normUrl = normalizeWebsiteUrl(officialWebsite);
    const isDuplicate =
      errors.length === 0 && (seenNames.has(normName) || (normUrl && seenUrls.has(normUrl)));

    if (errors.length > 0) {
      invalidCount += 1;
    } else if (isDuplicate) {
      duplicateCount += 1;
    } else {
      validCount += 1;
      seenNames.add(normName);
      if (normUrl) seenUrls.add(normUrl);
    }

    const record = errors.length === 0
      ? {
          id: `sponsor_${normName.replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 36)}_${idx + 1}`,
          companyName,
          industry,
          officialWebsite: new URL(officialWebsite).toString(),
          contactChannel,
          contactPerson,
          relevance,
          status: 'not_contacted',
          packageType,
          startDate: '',
          endDate: '',
          logoUrl: '',
          description: '',
          approved: false,
          enabled: false,
          updatedAt: new Date().toISOString(),
        }
      : null;

    previewRows.push({
      rowNumber: idx + 1,
      companyName: companyName || '(missing)',
      officialWebsite: officialWebsite || '(missing)',
      industry,
      contactChannel,
      packageType,
      valid: errors.length === 0,
      duplicate: isDuplicate,
      errors,
      record,
    });
  });

  return {
    ok: true,
    error: '',
    totalRows: rows.length,
    rows: previewRows,
    validCount,
    duplicateCount,
    invalidCount,
  };
}

export function importProspectsFromPreview(
  preview,
  existingProspects = loadOutreachProspects(),
  { skipDuplicates = true } = {}
) {
  if (!preview || !preview.ok) {
    return {
      ok: false,
      error: preview?.error || 'Invalid CSV preview.',
      totalRows: preview?.totalRows || 0,
      importedCount: 0,
      duplicatesSkipped: 0,
      invalidCount: preview?.invalidCount || 0,
      prospects: existingProspects,
    };
  }

  const toAdd = [];
  let duplicatesSkipped = 0;
  let invalidCount = 0;

  for (const row of preview.rows) {
    if (!row.valid || !row.record) {
      invalidCount += 1;
      continue;
    }
    if (row.duplicate && skipDuplicates) {
      duplicatesSkipped += 1;
      continue;
    }
    // Enforce safe defaults: Not contacted, never approved, never activated
    toAdd.push({
      ...row.record,
      status: 'not_contacted',
      approved: false,
      enabled: false,
    });
  }

  const next = [...toAdd, ...existingProspects];
  saveOutreachProspects(next);

  return {
    ok: true,
    error: '',
    totalRows: preview.totalRows,
    importedCount: toAdd.length,
    duplicatesSkipped,
    invalidCount,
    prospects: next,
  };
}
