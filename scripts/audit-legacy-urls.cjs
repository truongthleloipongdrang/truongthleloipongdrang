#!/usr/bin/env node
/**
 * Công cụ rà soát CHỈ-ĐỌC (Read-Only) các đường dẫn thư mục cũ `/truongthleloipongdrang/`
 * trong dữ liệu công khai của website Trường Tiểu học Lê Lợi – Xã Pơng Drang.
 *
 * NGUYÊN TẮC AN TOÀN BẮT BUỘC:
 * - TUYỆT ĐỐI CHỈ ĐỌC: không bao giờ ghi, sửa hay xóa dữ liệu trên Firestore hoặc mã nguồn.
 * - CHỈ quét dữ liệu công khai (`public/site-content.json`, `siteData/publicContent` và các
 *   bản ghi `status == "published"` trong `newsItems`, `activityItems`, `galleryItems`, `documentItems`).
 * - TUYỆT ĐỐI KHÔNG đọc các collection riêng tư (`privateStudents`, `studentResults`, `parentLinks`,
 *   `userRoles`, `roleInvitations`, `admissions`, `feedback`, `editorialLogs`).
 * - PHÂN BIỆT RÕ 3 TRẠNG THÁI:
 *   + `clean`      : Toàn bộ nguồn dự kiến đều đã kiểm tra thành công và phát hiện 0 liên kết cũ.
 *   + `findings`   : Toàn bộ nguồn dự kiến đều đã kiểm tra thành công và phát hiện >= 1 liên kết cũ.
 *   + `incomplete` : Có nguồn chưa kiểm tra được (lỗi kết nối/HTTP/cấu hình) — KHÔNG kết luận là "0 liên kết cũ".
 * - KHÔNG dùng `process.exit(0)` cho lỗi nghiêm trọng hoặc nguồn không thể kiểm tra:
 *   + Exit 0: `clean` hoặc `findings` (hoặc `incomplete` chỉ khi người dùng chủ động truyền `--allow-partial`).
 *   + Exit 2: `incomplete` (có nguồn Firestore/cục bộ không kiểm tra được).
 *   + Exit 1: Lỗi nghiêm trọng (tham số sai, crash, JSON cục bộ hỏng).
 * - Che giấu tuyệt đối email/số điện thoại cá nhân khỏi nhật ký và GitHub Actions Summary.
 *
 * Cách dùng:
 *   node scripts/audit-legacy-urls.cjs --project-id=<FIREBASE_PROJECT_ID>
 *   node scripts/audit-legacy-urls.cjs --local-only
 *   node scripts/audit-legacy-urls.cjs --local-only --json
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const PUBLIC_CONTENT_JSON = path.join(ROOT, 'public', 'site-content.json');
const LEGACY_URL_REGEX =
  /https?:\/\/truongthleloipongdrang\.github\.io\/truongthleloipongdrang(?:\/[^\s"'<>)]*|(?=$|[\s"'<>)?#]))|(?<![:/A-Za-z0-9_.-])\/truongthleloipongdrang(?:\/[^\s"'<>)]*|(?=$|[\s"'<>)?#]))/gi;

// Danh sách trắng các collection công khai duy nhất được phép đọc
const ALLOWED_PUBLIC_COLLECTIONS = [
  'newsItems',
  'activityItems',
  'galleryItems',
  'documentItems',
];

// Danh sách các trường nhạy cảm bị loại trừ tuyệt đối nếu vô tình xuất hiện trong object
const IGNORED_SENSITIVE_KEYS = new Set([
  'students',
  'privateStudents',
  'studentResults',
  'parentLinks',
  'userRoles',
  'roleInvitations',
  'admissionsRegistrations',
  'feedbackSubmissions',
  'password',
  'token',
  'apiKey',
]);

function sanitizeForPublicLog(raw) {
  return String(raw || '')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[redacted-email]')
    .replace(/(?:\+?84|0)(?:3|5|7|8|9)\d{8}\b/g, '[redacted-phone]');
}

function parseCliArgs(argv) {
  let projectId = (process.env.VITE_FIREBASE_PROJECT_ID || '').trim();
  let localOnly = false;
  let jsonOutput = false;
  let allowPartial = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--local-only') {
      localOnly = true;
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--allow-partial') {
      allowPartial = true;
    } else if (arg.startsWith('--project-id=')) {
      projectId = arg.slice('--project-id='.length).trim();
    } else if (arg === '--project-id' && i + 1 < argv.length) {
      projectId = String(argv[i + 1] || '').trim();
      i += 1;
    } else {
      throw new Error(`Tham so dong lenh khong hop le: ${arg}`);
    }
  }

  return { projectId, localOnly, jsonOutput, allowPartial };
}

function fromFsValue(v) {
  if (!v || typeof v !== 'object') return undefined;
  if ('stringValue' in v) return v.stringValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('integerValue' in v) return parseInt(v.integerValue, 10);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('nullValue' in v) return null;
  if ('arrayValue' in v) {
    return Array.isArray(v.arrayValue && v.arrayValue.values)
      ? v.arrayValue.values.map((item) => fromFsValue(item))
      : [];
  }
  if ('mapValue' in v) {
    const out = {};
    const fields = (v.mapValue && v.mapValue.fields) || {};
    for (const [k, fv] of Object.entries(fields)) {
      out[k] = fromFsValue(fv);
    }
    return out;
  }
  return undefined;
}

function fromFsDoc(doc) {
  const out = {};
  const fields = (doc && doc.fields) || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = fromFsValue(v);
  }
  if (doc && typeof doc.name === 'string') {
    const parts = doc.name.split('/');
    out.id = parts[parts.length - 1];
  }
  return out;
}

async function fetchWithTimeout(url, init, timeoutMs = 15000, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function fetchPublicSiteContentDoc(projectId, fetchImpl = fetch) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents/siteData/publicContent`;

  const res = await fetchWithTimeout(url, { method: 'GET' }, 15000, fetchImpl);
  if (res.status === 404) {
    return { exists: false, data: null };
  }
  if (!res.ok) {
    throw new Error(`siteData/publicContent HTTP ${res.status}`);
  }
  const json = await res.json();
  const rawPayload = json && json.fields && json.fields.payload && json.fields.payload.stringValue;
  if (!rawPayload) {
    return { exists: false, data: null };
  }
  const parsed = JSON.parse(rawPayload);
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Payload siteData/publicContent khong hop le');
  }
  const { students: _omitStudents, ...safePublic } = parsed;
  void _omitStudents;
  return { exists: true, data: safePublic };
}

async function queryPublishedPublicCollection(projectId, collectionName, fetchImpl = fetch) {
  if (!ALLOWED_PUBLIC_COLLECTIONS.includes(collectionName)) {
    throw new Error(`Tu choi truy cap collection khong nam trong danh sach cong khai: ${collectionName}`);
  }

  const queryUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    projectId
  )}/databases/(default)/documents:runQuery`;

  const collected = [];
  let lastDocName = null;
  const pageSize = 200;

  for (let page = 0; page < 15; page += 1) {
    const structuredQuery = {
      from: [{ collectionId: collectionName }],
      where: {
        fieldFilter: {
          field: { fieldPath: 'status' },
          op: 'EQUAL',
          value: { stringValue: 'published' },
        },
      },
      orderBy: [{ field: { fieldPath: '__name__' }, direction: 'ASCENDING' }],
      limit: pageSize,
    };

    if (lastDocName) {
      structuredQuery.startAt = {
        values: [{ referenceValue: lastDocName }],
        before: false,
      };
    }

    const res = await fetchWithTimeout(
      queryUrl,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ structuredQuery }),
      },
      15000,
      fetchImpl
    );

    if (!res.ok) {
      throw new Error(`Firestore ${collectionName} HTTP ${res.status}`);
    }

    const rows = await res.json();
    if (!Array.isArray(rows)) {
      throw new Error(`Firestore ${collectionName} phan hoi dinh dang khong hop le`);
    }
    const pageDocs = rows.filter((r) => r && r.document);
    for (const row of pageDocs) {
      collected.push(fromFsDoc(row.document));
    }

    if (pageDocs.length < pageSize) break;
    const nextCursor =
      pageDocs[pageDocs.length - 1] &&
      pageDocs[pageDocs.length - 1].document &&
      pageDocs[pageDocs.length - 1].document.name;
    if (!nextCursor || nextCursor === lastDocName) break;
    lastDocName = nextCursor;
  }

  return collected;
}

function scanValueForLegacyUrls(value, sourceLabel, fieldPath, findings) {
  if (typeof value === 'string') {
    const matches = value.match(LEGACY_URL_REGEX);
    if (matches && matches.length > 0) {
      const uniqueMatches = Array.from(new Set(matches.map((m) => sanitizeForPublicLog(m))));
      findings.push({
        source: sanitizeForPublicLog(sourceLabel),
        fieldPath: sanitizeForPublicLog(fieldPath),
        matches: uniqueMatches,
      });
    }
    return;
  }

  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      const itemHint =
        item && typeof item === 'object' && item.id
          ? `[id=${item.id}]`
          : `[${i}]`;
      scanValueForLegacyUrls(item, sourceLabel, `${fieldPath}${itemHint}`, findings);
    }
    return;
  }

  if (value && typeof value === 'object') {
    for (const [key, nested] of Object.entries(value)) {
      if (IGNORED_SENSITIVE_KEYS.has(key)) continue;
      const nextPath = fieldPath ? `${fieldPath}.${key}` : key;
      scanValueForLegacyUrls(nested, sourceLabel, nextPath, findings);
    }
  }
}

function loadLocalPublicFallback(contentPath = PUBLIC_CONTENT_JSON) {
  if (!fs.existsSync(contentPath)) {
    return { exists: false, data: null };
  }
  const parsed = JSON.parse(fs.readFileSync(contentPath, 'utf8'));
  if (!parsed || typeof parsed !== 'object') {
    throw new Error(`Tep ${contentPath} khong phai JSON object hop le`);
  }
  const { students: _omitStudents, ...safePublic } = parsed;
  void _omitStudents;
  return { exists: true, data: safePublic };
}

async function runLegacyUrlAudit(options = {}) {
  const projectId = String(options.projectId || '').trim();
  const localOnly = Boolean(options.localOnly);
  const fetchImpl = options.customFetch || fetch;
  const contentPath = options.publicContentJsonPath || PUBLIC_CONTENT_JSON;

  const findings = [];
  const checkedSources = [];
  const uncheckedSources = [];

  // 1. Luôn rà soát tệp dự phòng công khai cục bộ public/site-content.json
  try {
    const localResult = loadLocalPublicFallback(contentPath);
    if (localResult.exists && localResult.data) {
      checkedSources.push({
        source: 'local:public/site-content.json',
        kind: 'local',
        status: 'ok',
        itemCount: 1,
      });
      scanValueForLegacyUrls(localResult.data, 'local:public/site-content.json', '', findings);
    } else {
      uncheckedSources.push({
        source: 'local:public/site-content.json',
        kind: 'local',
        status: 'error',
        reason: 'Khong tim thay tep public/site-content.json',
      });
    }
  } catch (err) {
    uncheckedSources.push({
      source: 'local:public/site-content.json',
      kind: 'local',
      status: 'error',
      reason: sanitizeForPublicLog(err && err.message ? err.message : String(err)),
    });
  }

  // 2. Rà soát CHỈ-ĐỌC dữ liệu công khai trên Firestore (trừ khi bật --local-only)
  if (!localOnly) {
    if (!projectId) {
      uncheckedSources.push({
        source: 'firestore:siteData/publicContent',
        kind: 'firestore',
        status: 'skipped',
        reason: 'Thieu --project-id hoac VITE_FIREBASE_PROJECT_ID',
      });
      for (const col of ALLOWED_PUBLIC_COLLECTIONS) {
        uncheckedSources.push({
          source: `firestore:${col}`,
          kind: 'firestore',
          status: 'skipped',
          reason: 'Thieu --project-id hoac VITE_FIREBASE_PROJECT_ID',
        });
      }
    } else {
      try {
        const remotePublic = await fetchPublicSiteContentDoc(projectId, fetchImpl);
        checkedSources.push({
          source: 'firestore:siteData/publicContent',
          kind: 'firestore',
          status: remotePublic.exists ? 'ok' : 'empty',
          itemCount: remotePublic.exists ? 1 : 0,
        });
        if (remotePublic.exists && remotePublic.data) {
          scanValueForLegacyUrls(remotePublic.data, 'firestore:siteData/publicContent', '', findings);
        }
      } catch (err) {
        uncheckedSources.push({
          source: 'firestore:siteData/publicContent',
          kind: 'firestore',
          status: 'error',
          reason: sanitizeForPublicLog(err && err.message ? err.message : String(err)),
        });
      }

      for (const col of ALLOWED_PUBLIC_COLLECTIONS) {
        try {
          const docs = await queryPublishedPublicCollection(projectId, col, fetchImpl);
          checkedSources.push({
            source: `firestore:${col}`,
            kind: 'firestore',
            status: docs.length > 0 ? 'ok' : 'empty',
            itemCount: docs.length,
          });
          for (const doc of docs) {
            const docId = doc && doc.id ? doc.id : 'unknown';
            scanValueForLegacyUrls(doc, `firestore:${col}/${docId}`, '', findings);
          }
        } catch (err) {
          uncheckedSources.push({
            source: `firestore:${col}`,
            kind: 'firestore',
            status: 'error',
            reason: sanitizeForPublicLog(err && err.message ? err.message : String(err)),
          });
        }
      }
    }
  }

  const isComplete = uncheckedSources.length === 0;
  const auditStatus = !isComplete
    ? 'incomplete'
    : findings.length === 0
      ? 'clean'
      : 'findings';

  return {
    mode: 'read-only',
    auditStatus,
    complete: isComplete,
    checkedAt: new Date().toISOString(),
    projectId: localOnly ? null : projectId || null,
    checkedSources,
    uncheckedSources,
    scannedSources: checkedSources.map((s) =>
      s.kind === 'firestore' && s.source !== 'firestore:siteData/publicContent'
        ? `${s.source} (${s.itemCount} published)`
        : s.source
    ),
    totalFindings: findings.length,
    findings,
  };
}

function buildMarkdownSummary(report) {
  const statusBadge =
    report.auditStatus === 'clean'
      ? '✅ ĐÃ KIỂM TRA ĐẦY ĐỦ — 0 liên kết thư mục cũ'
      : report.auditStatus === 'findings'
        ? `⚠️ ĐÃ KIỂM TRA ĐẦY ĐỦ — Phát hiện ${report.totalFindings} vị trí có liên kết cũ`
        : `❌ CHƯA THỂ KIỂM TRA ĐẦY ĐỦ (${report.uncheckedSources.length} nguồn bị lỗi/bỏ qua — KHÔNG kết luận là 0 liên kết cũ)`;

  const lines = [
    '### Báo cáo rà soát CHỈ-ĐỌC đường dẫn thư mục cũ (`/truongthleloipongdrang/`)',
    '',
    `- **Trạng thái kiểm tra:** ${statusBadge}`,
    `- **Chế độ:** Chỉ đọc (tuyệt đối không sửa/xóa Firestore hay mã nguồn; không đọc collection riêng tư)`,
    `- **Thời điểm:** \`${report.checkedAt}\``,
    `- **Nguồn đã kiểm tra thành công (${report.checkedSources.length}):** ${
      report.checkedSources.length > 0
        ? report.checkedSources
            .map((s) => `\`${s.source}\` (${s.status}, ${s.itemCount})`)
            .join(', ')
        : '_Không có_'
    }`,
    `- **Nguồn chưa kiểm tra được (${report.uncheckedSources.length}):** ${
      report.uncheckedSources.length > 0
        ? report.uncheckedSources
            .map((u) => `\`${u.source}\` (${u.status}: ${sanitizeForPublicLog(u.reason)})`)
            .join('; ')
        : '_Không có_'
    }`,
    `- **Số vị trí phát hiện trong các nguồn đã kiểm tra:** **${report.totalFindings}**`,
    '',
  ];

  if (report.auditStatus === 'clean') {
    lines.push('✅ Toàn bộ nguồn dữ liệu công khai dự kiến đã được kiểm tra đầy đủ và không chứa liên kết thư mục cũ.');
  } else if (report.totalFindings > 0) {
    lines.push('| Nguồn công khai | Trường dữ liệu | Đường dẫn cũ phát hiện (đã lọc PII) |');
    lines.push('| --- | --- | --- |');
    for (const item of report.findings.slice(0, 50)) {
      lines.push(
        `| \`${sanitizeForPublicLog(item.source)}\` | \`${sanitizeForPublicLog(item.fieldPath || '(root)')}\` | ${item.matches
          .map((m) => `\`${sanitizeForPublicLog(m)}\``)
          .join('<br/>')} |`
      );
    }
    if (report.findings.length > 50) {
      lines.push('');
      lines.push(`_...và ${report.findings.length - 50} vị trí khác (chạy cục bộ với \`--json\` để xem đầy đủ)._`);
    }
  }

  lines.push('');
  return lines.join('\n');
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const report = await runLegacyUrlAudit(args);

  if (args.jsonOutput) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log('=== RA SOAT CHI-DOC DUONG DAN THU MUC CU (/truongthleloipongdrang/) ===');
    console.log(`Trang thai: ${report.auditStatus} (day du: ${report.complete})`);
    console.log(
      `Nguon da kiem tra (${report.checkedSources.length}): ${
        report.checkedSources.map((s) => `${s.source}[${s.status}:${s.itemCount}]`).join(', ') || '(khong co)'
      }`
    );
    if (report.uncheckedSources.length > 0) {
      console.error(`Nguon CHUA kiem tra duoc (${report.uncheckedSources.length}):`);
      for (const u of report.uncheckedSources) {
        console.error(` - ${u.source} [${u.status}]: ${sanitizeForPublicLog(u.reason)}`);
      }
    }
    console.log(`Tong so vi tri phat hien trong cac nguon da quet: ${report.totalFindings}`);
    for (const item of report.findings.slice(0, 30)) {
      console.log(
        ` - ${sanitizeForPublicLog(item.source)} :: ${sanitizeForPublicLog(item.fieldPath)} -> ${item.matches.join(', ')}`
      );
    }
    if (report.findings.length > 30) {
      console.log(` ...va ${report.findings.length - 30} vi tri khac.`);
    }
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    try {
      fs.appendFileSync(summaryPath, `\n${buildMarkdownSummary(report)}\n`, 'utf8');
    } catch {
      // Không làm lỗi thêm nếu môi trường không hỗ trợ ghi summary
    }
  }

  if (report.auditStatus === 'incomplete' && !args.allowPartial) {
    process.exit(2);
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(
      '[audit-legacy-urls] LOI NGHIEM TRONG:',
      sanitizeForPublicLog(err && err.message ? err.message : String(err))
    );
    process.exit(1);
  });
}

module.exports = {
  ALLOWED_PUBLIC_COLLECTIONS,
  IGNORED_SENSITIVE_KEYS,
  LEGACY_URL_REGEX,
  sanitizeForPublicLog,
  scanValueForLegacyUrls,
  runLegacyUrlAudit,
  buildMarkdownSummary,
};
