import test from 'node:test';
import assert from 'node:assert/strict';
import type { AuditRunConfig, ReportSynthesis } from '../types/audit';
import { buildActionPlanMarkdown } from './actionPlanMarkdown';
import { getReportDepth, getReportDepthForConfig, REPORT_DEPTHS } from './reportDepth';

test('report depth differentiates low, medium and high', () => {
  assert.equal(getReportDepth('low').competitorLimit, 3);
  assert.equal(getReportDepth('low').recommendationLimit, 3);
  assert.equal(getReportDepth('low').appendix, 'none');
  assert.equal(getReportDepth('low').showIab, false);
  assert.equal(getReportDepth('low').showTechnicalSection, false);
  assert.equal(getReportDepth('low').showMethodology, false);

  assert.equal(getReportDepth('medium').competitorLimit, 5);
  assert.equal(getReportDepth('medium').recommendationLimit, 10);
  assert.equal(getReportDepth('medium').appendix, 'summary');
  assert.equal(getReportDepth('medium').showIab, true);
  assert.equal(getReportDepth('medium').showQuestionGroupAnalysis, false);
  assert.equal(getReportDepth('medium').showMethodology, true);

  assert.equal(getReportDepth('high').competitorLimit, 10);
  assert.ok(getReportDepth('high').recommendationLimit > 10);
  assert.equal(getReportDepth('high').appendix, 'full');
  assert.equal(getReportDepth('high').showQuestionGroupAnalysis, true);
});

test('infers report depth for legacy audits without audit_level', () => {
  assert.equal(getReportDepthForConfig({ question_count: 50, repeat_count: 3 }).level, 'high');
  assert.equal(getReportDepthForConfig({ question_count: 25, repeat_count: 2 }).level, 'medium');
  assert.equal(getReportDepthForConfig({ question_count: 10, repeat_count: 2 }).level, 'medium');
});

test('report depth defaults to medium for old audits', () => {
  assert.equal(getReportDepth(undefined).level, 'medium');
  assert.equal(getReportDepth(null).level, 'medium');
  assert.equal(getReportDepth('unknown').level, 'medium');
  assert.equal(REPORT_DEPTHS.high.label, 'GEO Strategy Audit');
});

const config: AuditRunConfig = {
  website_url: 'https://example.com/dich-vu',
  brand_name: 'Thương hiệu Việt',
  brand_aliases: [],
  competitors: [],
  market: 'Việt Nam',
  industry: 'Dịch vụ',
  question_count: 10,
  repeat_count: 1,
  platforms: [],
  max_crawl_pages: 10,
  audit_level: 'low',
};

const synthesis: ReportSynthesis = {
  executive_summary: 'Một số trang dịch vụ thiếu dữ liệu có cấu trúc.',
  top_findings: [],
  strengths: [],
  weaknesses: [],
  generated_at: '2026-12-14T00:00:00Z',
  action_plan: Array.from({ length: 12 }, (_, index) => ({
    code: `GEO-${index + 1}`,
    title: `Cải thiện trang ${index + 1}`,
    description: 'Kiểm tra và cập nhật JSON-LD.',
    category: index % 2 === 0 ? 'technical' : 'content',
    priority: 'high',
    effort: 'M',
    rationale: 'Giúp AI nhận diện thông tin dịch vụ.',
    evidence_ref: index === 0 ? 'D5-1\nhttps://example.com/dich-vu' : '',
  })),
};

test('action plan Markdown contains instructions and evidence for each included category', () => {
  const markdown = buildActionPlanMarkdown({ config }, synthesis);

  assert.match(markdown, /https:\/\/example\.com\/dich-vu/);
  assert.match(markdown, /Thương hiệu Việt/);
  assert.match(markdown, /## Hướng dẫn cho AI agent/);
  assert.match(markdown, /Một số trang dịch vụ thiếu dữ liệu có cấu trúc\./);
  assert.match(markdown, /### GEO-1 — Cải thiện trang 1/);
  assert.match(markdown, /Kỹ thuật/);
  assert.match(markdown, /Nội dung/);
  assert.match(markdown, /Ưu tiên cao/);
  assert.match(markdown, /Giúp AI nhận diện thông tin dịch vụ/);
  assert.match(markdown, /> D5-1\n> https:\/\/example\.com\/dich-vu/);
  assert.equal(markdown.match(/\*\*Bằng chứng từ audit\*\*/g)?.length, 1);
});

test('action plan Markdown follows the recommendation limit of the current report depth', () => {
  for (const [audit_level, expected] of [['low', 3], ['medium', 10], ['high', 12]] as const) {
    const markdown = buildActionPlanMarkdown({ config: { ...config, audit_level } }, synthesis);
    assert.equal(markdown.match(/^### GEO-/gm)?.length, expected);
  }
});
