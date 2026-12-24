import { ArrowLeft, MapPin, Users } from 'lucide-react';
import { DemoBadge, fa } from './ui';

export interface ClanCardData {
  id: number;
  name: string;
  surname: string;
  village: string;
  region: 'east' | 'west';
  region_label?: string;
  description: string;
  color: string;
  verified?: boolean;
  is_demo?: boolean;
  member_count: number;
  parent_name?: string | null;
  origin_tags?: string[];
  densest_region?: string;
  managers?: { id: number; name: string }[];
  parent_clan_id?: number | null;
  ethnicity_id?: number | null;
  ethnicity_name?: string | null;
  total_members?: number;
  pending_count?: number;
}

export function ClanCard({ clan, onManage, onEdit }: { clan: ClanCardData; onManage?: (clan: ClanCardData) => void; onEdit?: (clan: ClanCardData) => void }) {
  return (
    <article className="pf-clan-card" style={{ ['--clan-color' as string]: clan.color || '#e8b56a' }}>
      <span className="pf-clan-strip" aria-hidden="true" />
      <a className="pf-clan-link-main" href={`#/clan/${clan.id}`} aria-label={`کاوش سه‌بعدی ${clan.name}`}>
        <div className="pf-clan-top">
          <span className="pf-clan-avatar" aria-hidden="true">
            {clan.surname?.slice(0, 1) || 'ط'}
          </span>
          <div className="pf-clan-head">
            <h3>{clan.name} {clan.is_demo ? <DemoBadge small /> : null}</h3>
            <span className="pf-clan-region">
              <MapPin size={12} /> {clan.village}
            </span>
            {clan.parent_name && <span className="pf-clan-region" style={{ color: '#f4c97a' }}>زیرطایفه‌ی {clan.parent_name}</span>}
          </div>
          {clan.verified && <span className="pf-verified" title="اطلاعات پایه تأییدشده">✓</span>}
        </div>
        <p className="pf-clan-desc">{clan.description || 'اطلاعات این طایفه در حال تکمیل است.'}</p>
        {clan.densest_region && <span className="pf-clan-region">پرتراکم‌ترین منطقه‌ی سکونت: {clan.densest_region}</span>}
        {clan.managers && clan.managers.length > 0 && <span className="pf-clan-region">مسئولان بروزرسانی: {clan.managers.map((m) => m.name).join('، ')}</span>}
        <div className="pf-clan-foot">
          <span className="pf-clan-count">
            <Users size={14} /> {fa(clan.member_count)} عضو عمومی
            {clan.total_members !== undefined && clan.total_members !== clan.member_count ? ` · ${fa(clan.total_members)} کل` : ''}
          </span>
          <span className="pf-clan-link">
            کاوش سه‌بعدی <ArrowLeft size={14} />
          </span>
        </div>
      </a>
      <div className="pf-row gap-sm">
        <a className="pf-btn ghost sm" href={`#/tribe/${clan.id}`}>صفحه‌ی طایفه</a>
        {onEdit && <a className="pf-btn ghost sm" href="#/admin/members">ویرایش و تأیید اعضا</a>}
        {onEdit && (
          <button type="button" className="pf-btn ghost sm" onClick={() => onEdit(clan)}>
            ویرایش / پیوند طایفه
          </button>
        )}
        {onManage && (
          <button type="button" className="pf-btn ghost sm" onClick={() => onManage(clan)}>
            انتخاب مسئولان بروزرسانی
          </button>
        )}
      </div>
    </article>
  );
}
