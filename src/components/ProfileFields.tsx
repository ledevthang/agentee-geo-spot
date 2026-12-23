import { profileLabels, type ProfileFields } from '../lib/person';
import type { PersonProfile } from '../types/audit';
const hints: ProfileFields = {
  name: 'Nguyễn Văn An',
  role: 'Founder',
  industry: 'AI, chuyển đổi số',
  market: 'Việt Nam',
  aliases: 'Alex Nguyen',
  organization: 'ABC Technology',
  audience: 'Doanh nghiệp SME',
  positioning: 'Cố vấn AI cho SME',
  profiles: 'https://www.linkedin.com/in/…',
  peers: 'Tên từng người',
};
export function ProfileInputs({
  fields,
  change,
  sources,
  v2,
}: {
  fields: ProfileFields;
  change: (next: ProfileFields) => void;
  v2?: boolean;
  sources?: PersonProfile['sources'];
}) {
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      {(Object.keys(profileLabels) as (keyof ProfileFields)[])
        .filter((key) => v2 || (key !== 'specialties' && key !== 'project'))
        .map((key) => (
          <label key={key} className="text-xs font-semibold text-ink">
            {profileLabels[key]}{' '}
            {sources?.[key] === 'website' && (
              <span className="text-xs font-normal text-brand">· Từ website</span>
            )}
            <input
              className="ui-input mt-1 h-10 text-sm font-normal"
              value={fields[key] || ''}
              placeholder={hints[key]}
              onChange={(e) => change({ ...fields, [key]: e.target.value })}
            />
          </label>
        ))}
      <p className="text-xs text-slate-ink sm:col-span-2">
        Phân cách nhiều mục bằng dấu phẩy. Có thể thêm tối đa 5 URL hồ sơ công khai.
      </p>
    </div>
  );
}
