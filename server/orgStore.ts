import fs from 'node:fs';
import path from 'node:path';

export type OrgRole = 'org_admin' | 'org_member';
export type OrgStatus = 'active' | 'disabled';

export interface Organization {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

export interface OrgMember {
  id: string;
  org_id: string;
  email: string;
  name: string;
  role: OrgRole;
  status: OrgStatus;
  keycloak_sub?: string;
  created_at: string;
}

interface OrgFile {
  organizations: Organization[];
  members: OrgMember[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
const ORG_FILE = path.join(DATA_DIR, 'orgs.json');

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function normalizeSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function memberId(): string {
  return `mem-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export class OrgStore {
  private organizations = new Map<string, Organization>();
  private members = new Map<string, OrgMember>();
  private loaded = false;
  private readonly filePath: string;

  constructor(filePath: string = ORG_FILE) {
    this.filePath = filePath;
  }

  private ensureLoaded() {
    if (this.loaded) return;
    this.loaded = true;
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<OrgFile>;
        for (const org of parsed.organizations ?? []) {
          if (org?.id) this.organizations.set(org.id, org);
        }
        for (const member of parsed.members ?? []) {
          if (member?.id) this.members.set(member.id, member);
        }
      }
    } catch {
      // fall through to seed
    }
    if (this.organizations.size === 0) {
      this.seed();
    }
  }

  private seed() {
    const now = new Date().toISOString();
    const defaultId = process.env.DEFAULT_ORG_ID?.trim() || 'twendee';
    const defaultName = process.env.DEFAULT_ORG_NAME?.trim() || 'Twendee';
    const org: Organization = {
      id: defaultId,
      name: defaultName,
      slug: normalizeSlug(defaultId) || 'twendee',
      created_at: now,
    };
    this.organizations.set(org.id, org);

    const seedAdmins = [
      process.env.SUPER_ADMIN_EMAIL,
      process.env.TWENDEE_ADMIN_EMAIL,
    ].filter((email): email is string => Boolean(email?.trim()));

    for (const email of seedAdmins) {
      const normalized = normalizeEmail(email);
      const existing = this.findMemberByEmail(normalized);
      if (existing) continue;
      const member: OrgMember = {
        id: memberId(),
        org_id: org.id,
        email: normalized,
        name: normalized.split('@')[0].replace(/[._-]+/g, ' '),
        role: 'org_admin',
        status: 'active',
        created_at: now,
      };
      this.members.set(member.id, member);
    }
    this.persist();
  }

  private persist() {
    try {
      const dir = path.dirname(this.filePath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      const payload: OrgFile = {
        organizations: Array.from(this.organizations.values()).sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        ),
        members: Array.from(this.members.values()).sort((a, b) =>
          a.created_at.localeCompare(b.created_at)
        ),
      };
      const temp = `${this.filePath}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(temp, this.filePath);
    } catch {
      // ignore disk errors in read-only environments
    }
  }

  listOrganizations(): Organization[] {
    this.ensureLoaded();
    return Array.from(this.organizations.values()).sort((a, b) => a.name.localeCompare(b.name));
  }

  getOrganization(idOrSlug: string): Organization | undefined {
    this.ensureLoaded();
    const key = idOrSlug.trim().toLowerCase();
    return (
      this.organizations.get(idOrSlug) ??
      Array.from(this.organizations.values()).find(
        (org) => org.slug.toLowerCase() === key || org.id.toLowerCase() === key
      )
    );
  }

  createOrganization(input: { name: string; slug?: string }): Organization {
    this.ensureLoaded();
    const name = input.name.trim();
    if (!name) throw new Error('Tên tổ chức không được để trống.');
    const baseSlug = normalizeSlug(input.slug || name);
    if (!baseSlug) throw new Error('Slug tổ chức không hợp lệ.');
    let slug = baseSlug;
    let suffix = 2;
    while (this.getOrganization(slug)) {
      slug = `${baseSlug}-${suffix++}`;
    }
    const org: Organization = {
      id: slug,
      name,
      slug,
      created_at: new Date().toISOString(),
    };
    this.organizations.set(org.id, org);
    this.persist();
    return org;
  }

  listMembers(orgIdValue: string): OrgMember[] {
    this.ensureLoaded();
    return Array.from(this.members.values())
      .filter((member) => member.org_id === orgIdValue)
      .sort((a, b) => a.email.localeCompare(b.email));
  }

  getMember(id: string): OrgMember | undefined {
    this.ensureLoaded();
    return this.members.get(id);
  }

  findMemberByEmail(email: string): OrgMember | undefined {
    this.ensureLoaded();
    const normalized = normalizeEmail(email);
    return Array.from(this.members.values()).find(
      (member) => normalizeEmail(member.email) === normalized
    );
  }

  findMemberBySub(sub: string): OrgMember | undefined {
    this.ensureLoaded();
    return Array.from(this.members.values()).find((member) => member.keycloak_sub === sub);
  }

  addMember(input: {
    org_id: string;
    email: string;
    name: string;
    role: OrgRole;
    keycloak_sub?: string;
    status?: OrgStatus;
  }): OrgMember {
    this.ensureLoaded();
    const email = normalizeEmail(input.email);
    const existing = this.findMemberByEmail(email);
    if (existing) {
      if (existing.org_id !== input.org_id) {
        throw new Error('Email này đã thuộc một tổ chức khác.');
      }
      return this.updateMember(existing.id, {
        name: input.name || existing.name,
        role: input.role,
        keycloak_sub: input.keycloak_sub || existing.keycloak_sub,
        status: input.status ?? existing.status,
      });
    }
    const member: OrgMember = {
      id: memberId(),
      org_id: input.org_id,
      email,
      name: input.name.trim() || email.split('@')[0],
      role: input.role,
      status: input.status ?? 'active',
      keycloak_sub: input.keycloak_sub,
      created_at: new Date().toISOString(),
    };
    this.members.set(member.id, member);
    this.persist();
    return member;
  }

  updateMember(
    id: string,
    patch: Partial<Pick<OrgMember, 'name' | 'role' | 'status' | 'keycloak_sub'>>
  ): OrgMember {
    this.ensureLoaded();
    const member = this.members.get(id);
    if (!member) throw new Error('Không tìm thấy thành viên.');
    const next: OrgMember = {
      ...member,
      ...patch,
      email: member.email,
      id: member.id,
      org_id: member.org_id,
    };
    this.members.set(id, next);
    this.persist();
    return next;
  }

  ensureMemberForUser(input: {
    sub: string;
    email: string;
    name: string;
    defaultOrgId: string;
    role: OrgRole;
  }): OrgMember {
    this.ensureLoaded();
    const existing =
      this.findMemberBySub(input.sub) ?? this.findMemberByEmail(input.email);
    if (existing) {
      if (existing.status !== 'active') {
        throw new Error('Tài khoản đã bị vô hiệu hóa.');
      }
      return this.updateMember(existing.id, {
        name: input.name || existing.name,
        keycloak_sub: input.sub,
      });
    }
    return this.addMember({
      org_id: input.defaultOrgId,
      email: input.email,
      name: input.name,
      role: input.role,
      keycloak_sub: input.sub,
    });
  }
}

export const orgStore = new OrgStore();
