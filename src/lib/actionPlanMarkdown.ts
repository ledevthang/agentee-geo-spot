import {usesPersonalReport} from './person';
import type { ActionPlanItem, AuditRun, ReportSynthesis } from '../types/audit';
import { getReportDepthForConfig } from './reportDepth';

export const ACTION_PRIORITY_LABEL: Record<ActionPlanItem['priority'], string> = {
  high: 'Ưu tiên cao',
  medium: 'Trung bình',
  low: 'Thấp',
};

export const ACTION_CATEGORY_LABEL: Record<ActionPlanItem['category'], string> = {
  technical: 'Kỹ thuật',
  content: 'Nội dung',
  brand: 'Thương hiệu',
};

type ActionPlanAudit = Pick<AuditRun, 'config' | 'scores' | 'is_sample'>;

function inlineText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().replace(/[\\`*_\[\]<>]/g, '\\$&');
}

function quotedText(value: string): string {
  return value.trim().split(/\r\n?|\n/).map((line) => `> ${inlineText(line)}`).join('\n');
}

export function buildActionPlanMarkdown(audit: ActionPlanAudit, synthesis: ReportSynthesis): string {
  const { config, scores } = audit;
  const depth = getReportDepthForConfig(config);
  const person=usesPersonalReport(config);
  const items = person?synthesis.action_plan:synthesis.action_plan.slice(0, depth.recommendationLimit);
  const lines = [
    person?'# Kế hoạch cải thiện nhân hiệu':'# Kế hoạch cải thiện website',
    '',
    `- **Website** — ${inlineText(config.website_url)}`,
    `- **${person?'Nhân hiệu':'Thương hiệu'}** — ${inlineText(config.brand_name)}`,
    `- **Gói audit** — ${depth.label}${audit.is_sample ? ' (dữ liệu mẫu)' : ''}`,
    `- **Ngày tổng hợp** — ${inlineText(synthesis.generated_at)}`,
  ];

  if(person) lines.push('- **Điểm Nhân hiệu** — '+(scores?.personal?.total??'Chưa đủ dữ liệu'));
  else if (scores) {
    lines.push(
      `- **Điểm GEO** — ${scores.geo_total}/100`,
      `- **Điểm kỹ thuật** — ${scores.technical_score}/100`,
      `- **Điểm hiển thị trên AI** — ${scores.visibility_score}/100`,
    );
  }

  lines.push(
    '',
    '## Hướng dẫn cho AI agent',
    '',
    '1. Đối chiếu từng đề xuất và bằng chứng với website và mã nguồn hiện tại. Xác minh URL hoặc tệp cần sửa trước khi triển khai.',
    '2. Xử lý các mục ưu tiên cao trước. Dùng thông tin đã xác minh khi cập nhật nội dung và dữ liệu có cấu trúc.',
    '3. Chạy các kiểm tra của dự án và đối chiếu lại các URL đã sửa. Ghi rõ thay đổi, cách kiểm tra và các mục còn chờ xác minh.',
    '',
    '## Tóm tắt audit',
    '',
    quotedText(synthesis.executive_summary),
    '',
    '## Đầu việc đề xuất',
  );

  if (items.length === 0) {
    lines.push('', 'Kế hoạch hiện chưa có đầu việc.');
  }

  for (const item of items) {
    lines.push(
      '',
      `### ${inlineText(item.code)} — ${inlineText(item.title)}`,
      '',
      `- **Nhóm** — ${ACTION_CATEGORY_LABEL[item.category]}`,
      `- **Mức ưu tiên** — ${ACTION_PRIORITY_LABEL[item.priority]}`,
      `- **Công sức (S/M/L)** — ${item.effort}`,
      '',
      '**Việc cần làm**',
      '',
      quotedText(item.description),
      '',
      '**Lý do ưu tiên**',
      '',
      quotedText(item.rationale),
    );
    if (item.evidence_ref?.trim()) {
      lines.push('', '**Bằng chứng từ audit**', '', quotedText(item.evidence_ref));
    }
  }

  return `${lines.join('\n')}\n`;
}
