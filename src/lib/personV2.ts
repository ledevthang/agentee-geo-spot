import type { AuditQuestion, AuditRunConfig } from '../types/audit';
import { isBrandedQuestionCategory, validateQuestionBrandScope } from './brandLeak';
import {
  personScope,
  contains,
  normalize,
  profileFields,
  profileLabels,
  topics,
  type ProfileFields,
} from './person';

export const requiredFields = {
  name: 'Xác định người cần đo',
  role: 'Phân biệt người trùng tên',
  industry: 'Cung cấp ngữ cảnh nghề nghiệp',
  specialties: 'Đo từng chủ đề. Đặt chủ đề ưu tiên trước, phân cách bằng dấu phẩy',
  market: 'Giới hạn phạm vi hoạt động',
  positioning: 'Đối chiếu cách AI mô tả bạn',
};
export function missingFields(f: ProfileFields) {
  return (Object.keys(requiredFields) as (keyof typeof requiredFields)[]).filter(
    (k) => !normalize(f[k]),
  );
}
export function requireProfile(c: AuditRunConfig) {
  const missing = missingFields(profileFields(c));
  if (!c.person_version || !c.person_profile?.confirmed || missing.length)
    throw new Error('Cần xác nhận hồ sơ đầy đủ. ' + missing.map((k) => profileLabels[k]).join(', '));
}

export const personalCategories = {
  brand: 'Hỏi trực tiếp về cá nhân',
  comparison: 'So sánh',
  category: 'Tìm chuyên gia trong ngành',
  buying_advice: 'Tư vấn lựa chọn',
  problem_solving: 'Giải quyết vấn đề',
};
function hasContext(c: AuditRunConfig, text: string) {
  const p = c.person_profile!;
  const outside = ' ' + normalize(text) + ' ';
  const name = ' ' + normalize(c.brand_name) + ' ';
  return [p.role, p.organization, p.project, ...c.brand_aliases].some((term) =>
    contains(outside.replaceAll(name, ' '), term),
  );
}
export function addContext(c: AuditRunConfig, text: string) {
  if (!text || hasContext(c, text)) return text;
  const index = text.toLowerCase().indexOf(c.brand_name.toLowerCase());
  if (index < 0) return text;
  const p = c.person_profile!;
  const label = [
    p.role,
    p.organization && !contains(p.role, p.organization) ? p.organization : undefined,
  ]
    .filter(Boolean)
    .join(' · ');
  const end = index + c.brand_name.length;
  return text.slice(0, end) + ' (' + label + ')' + text.slice(end);
}
const identity = [
  'Dấu hiệu phân biệt người trùng tên',
  'Trang giới thiệu chính thức',
  'Vai trò nghề nghiệp hiện tại',
  'Phạm vi địa lý hoạt động',
  'Quá trình hoạt động',
  'Tổ chức có liên hệ',
  'Hồ sơ tác giả',
  'Kênh công khai do cá nhân quản lý',
  'Tên gọi khác',
  'Hoạt động gần nhất',
  'Nguồn độc lập xác định danh tính',
  'Đầu mối liên hệ nghề nghiệp',
  'Thông tin nhất quán giữa các hồ sơ',
  'Mốc bắt đầu hoạt động',
  'Tư cách tham gia sự kiện',
  'Thông tin có thể gây nhầm lẫn',
  'Liên hệ giữa cá nhân và tên miền',
  'Vai trò trong dự án công khai',
  'Tư cách thành viên cộng đồng nghề nghiệp',
  'Chủ đề phát biểu tại hội thảo để xác định đúng diễn giả',
  'Vai trò trong các cuộc phỏng vấn',
  'Đơn vị xuất bản nội dung của cá nhân',
  'Địa điểm làm việc công khai',
  'Vai trò trước đây',
  'Thông tin tiểu sử chưa thể kiểm chứng',
];
const expertise = [
  'Chủ đề chuyên sâu',
  'Đối tượng được phục vụ',
  'Phương pháp làm việc',
  'Vấn đề chính giúp giải quyết',
  'Nội dung hướng dẫn thực hành',
  'Điểm khác biệt trong cách tiếp cận',
  'Phân tích tình huống',
  'Giá trị mang lại cho khách hàng',
  'Tài liệu chuyên môn',
  'Phạm vi dịch vụ',
  'Quan điểm về sai lầm thường gặp',
  'Cách tự giới thiệu nghề nghiệp',
  'Công cụ thường đề cập',
  'Cách nguồn độc lập mô tả vai trò',
  'Tiêu chí đánh giá kết quả',
  'Bối cảnh ứng dụng',
  'Quy trình giải quyết vấn đề',
  'Nhu cầu phù hợp nhất',
  'Giới hạn chuyên môn',
  'Phân khúc phục vụ',
  'Chủ đề giao thoa với lĩnh vực khác',
  'Vai trò khi phối hợp nhiều chuyên gia',
  'Cách giải thích cho người mới',
  'Định hướng phát triển chuyên môn',
  'Bằng chứng cho năng lực thực hành',
];
export function slots(c: AuditRunConfig): AuditQuestion[] {
  requireProfile(c);
  const subjects = topics(c);
  const half = Math.ceil(c.question_count / 2);
  return Array.from({ length: c.question_count }, (_, i) => {
    const named = i < half;
    const j = named ? i : i - half;
    const positioning_probe = !named && j % 2 === 1;
    const n = Math.floor(j / 2);
    return {
      id: 'v2-' + (i + 1),
      text: '',
      category: 'brand',
      person_group: named ? 'identity' : 'expertise',
      purpose: (named ? identity : expertise)[j],
      positioning_probe,
      topic:
        named || positioning_probe
          ? c.industry
          : subjects[
              n % 2 === 0 || subjects.length === 1 ? 0 : 1 + (Math.floor(n / 2) % (subjects.length - 1))
            ],
      has_brand_name: true,
      max_level: 'mentioned',
      approved: false,
    };
  });
}
function similar(a: string, b: string) {
  const words = (s: string) => new Set(normalize(s).split(' '));
  const x = words(a),
    y = words(b);
  const common = [...x].filter((w) => y.has(w)).length;
  return common / Math.min(x.size, y.size) >= 0.94 || common / (x.size + y.size - common) > 0.82;
}
export function reviewQuestion(
  c: AuditRunConfig,
  q: AuditQuestion,
  text: string,
  others: AuditQuestion[],
): AuditQuestion {
  const p = c.person_profile!;
  const host = new URL(c.website_url).hostname.replace(/^www\./, '');
  const facts = [
    c.brand_name,
    ...c.brand_aliases,
    c.industry,
    c.market,
    p.role,
    p.organization,
    p.project,
    p.audience,
    p.positioning,
    host,
    ...topics(c),
  ].filter((x): x is string => !!x && contains(text, x));
  const flags: string[] = [];
  if (c.person_questions === 'brand') {
    const branded = isBrandedQuestionCategory(q.category);
    const scope = validateQuestionBrandScope({
      text,
      category: q.category,
      brandName: c.brand_name,
      brandAliases: c.brand_aliases,
      websiteUrl: c.website_url,
      brandDomains: c.brand_domains,
      ownedProducts: c.owned_products,
    });
    if (branded) {
      if (!contains(text, c.brand_name)) flags.push('Thiếu họ tên công khai');
      if (!hasContext(c, text)) flags.push('Thêm chức danh, nghệ danh, công ty hoặc dự án đã xác nhận');
    } else if (scope.flags.length || personScope(c, text, q.category).flags.length)
      flags.push('Câu không nêu tên đang tiết lộ danh tính');
    if (!text) flags.push('Thiếu câu hỏi');
    if (others.some((o) => o.id !== q.id && o.text && similar(o.text, text)))
      flags.push('Trùng ý với câu khác');
    return {
      ...q,
      text,
      text_vi: undefined,
      has_brand_name: scope.hasBrandName || contains(text, c.brand_name),
      supplied_facts: [...new Set(facts)],
      validation_flags: flags,
      approved: q.approved && !flags.length,
    };
  }
  if (!contains(text, c.brand_name)) flags.push('Thiếu họ tên công khai');
  if (![c.industry, p.role, p.organization, host, ...topics(c)].some((x) => contains(text, x)))
    flags.push('Thiếu ngữ cảnh phân biệt');
  if (q.person_group === 'expertise' && !q.positioning_probe && !contains(text, q.topic))
    flags.push('Thiếu chủ đề ' + q.topic);
  if (/\b(so sanh|nen chon ai|nen lien he ai|nen thue|recommend|compare)\b/.test(normalize(text)))
    flags.push('Ngoài phạm vi nhận diện và chuyên môn');
  if (contains(text, p.positioning)) flags.push('Đã tiết lộ định vị');
  if (!text.endsWith('?') || text.split('?').length !== 2 || text.length > 350)
    flags.push('Cần một câu hỏi rõ ràng');
  if (
    /\b(noi tieng|hang dau|da dat giai|nhieu nam kinh nghiem|award winning|renowned)\b/.test(
      normalize(text),
    )
  )
    flags.push('Giả định thành tựu');
  if (others.some((o) => o.id !== q.id && o.text && similar(o.text, text)))
    flags.push('Trùng ý với câu khác');
  return {
    ...q,
    text,
    text_vi: undefined,
    supplied_facts: [...new Set(facts)],
    validation_flags: flags,
    approved: !flags.length && q.approved,
  };
}
export function reviewSet(c: AuditRunConfig, original: AuditQuestion[], incoming: AuditQuestion[]) {
  requireProfile(c);
  if (c.person_questions && incoming.length > c.question_count)
    throw new Error('Vượt số câu hỏi của gói.');
  const seen = new Set<string>();
  const result: AuditQuestion[] = [];
  for (const item of incoming) {
    const saved = original.find((o) => o.id === item?.id);
    if (!item || typeof item.id !== 'string' || seen.has(item.id) || typeof item.text !== 'string')
      throw new Error('Câu hỏi không hợp lệ.');
    let q = saved;
    if (c.person_questions === 'brand') {
      const { id, category, max_level } = item;
      if (
        (!saved && !/^q-custom-\d+$/.test(id)) ||
        typeof category !== 'string' ||
        !Object.hasOwn(personalCategories, category) ||
        !['recommended', 'evaluated', 'positioned'].includes(max_level)
      )
        throw new Error('Nhóm hoặc mức tối đa không hợp lệ.');
      q = {
        id,
        category,
        max_level,
        text: item.text,
        has_brand_name: false,
        approved: false,
        purpose: personalCategories[category],
      };
    }
    if (!q) throw new Error('Câu hỏi không hợp lệ.');
    seen.add(q.id);
    const next = reviewQuestion(c, q, item.text.trim(), result);
    if (saved && next.text === saved.text) {
      next.text_vi = saved.text_vi;
      if (!next.text && saved.validation_flags?.length) next.validation_flags = saved.validation_flags;
    }
    next.approved = !!item.approved && !next.validation_flags?.length;
    result.push(next);
  }
  return result;
}
export function reviewIssue(c: AuditRunConfig, checked: AuditQuestion[]) {
  if (checked.some((q) => q.validation_flags?.length)) return 'Sửa hoặc bỏ các câu lỗi trước khi chạy.';
  if (c.person_version === 3) return checked.some((q) => q.approved) ? '' : 'Duyệt ít nhất một câu hỏi.';
  if (c.person_questions === 'brand')
    return checked.some((q) => q.approved && isBrandedQuestionCategory(q.category))
      ? ''
      : 'Duyệt ít nhất một câu đích danh để chấm điểm.';
  return ['identity', 'expertise'].some((g) => !checked.some((q) => q.person_group === g && q.approved))
    ? 'Duyệt ít nhất một câu mỗi nhóm.'
    : '';
}
export function requireRunnable(c: AuditRunConfig, questions: AuditQuestion[]) {
  if (!c.person_version) return;
  const checked = reviewSet(c, questions, questions);
  const issue = reviewIssue(c, checked);
  if (issue) throw new Error(issue);
}
